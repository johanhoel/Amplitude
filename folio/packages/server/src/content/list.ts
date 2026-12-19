// The admin and REST post list (PLAN 7.4 `GET /api/v1/posts`, 13.1 status views): filters, sort and paging, with
// what a user may see decided per type. Published posts are public; other statuses need the type's edit
// capability, and other people's private posts read_private as well (6.3).
import type { Database } from 'better-sqlite3';
import type { User } from '@folio/shared/hooks';
import type { PostStatus } from '@folio/shared/schema';
import { can } from '../auth/users.js';
import { HttpError } from '../runtime/errors.js';
import { getPostType } from './post-types.js';
import type { PostRow } from './rows.js';
import { typeCaps } from './save.js';
import { ftsQuery } from './search.js';

export const LIST_ORDER_BY = ['date', 'title', 'modified', 'menu_order', 'id', 'relevance'] as const;
export type ListOrderBy = (typeof LIST_ORDER_BY)[number];

export interface ListQuery {
  type: string;
  status?: PostStatus[];
  lang?: string;
  author?: number[];
  term?: number[];
  search?: string;
  parent?: number;
  sticky?: boolean;
  translationGroup?: string;
  /** YYYY-MM of the publish date (the month filter of 13.1). */
  month?: string;
  orderBy?: ListOrderBy;
  order?: 'asc' | 'desc';
  page: number;
  perPage: number;
}

export type StatusCounts = Record<'all' | 'mine' | PostStatus, number>;

interface Visibility {
  /** Statuses this user may list. */
  statuses: PostStatus[];
  /** Restricts private posts to the user's own. */
  ownPrivateOnly: boolean;
  userId: number | null;
}

const EDITOR_STATUSES: PostStatus[] = ['draft', 'pending', 'scheduled', 'published', 'private', 'trash'];

async function visibility(user: User | null, type: string): Promise<Visibility> {
  const caps = typeCaps(type);
  if (user === null || !(await can(user, caps.edit))) return { statuses: ['published'], ownPrivateOnly: true, userId: user?.id ?? null };
  return { statuses: EDITOR_STATUSES, ownPrivateOnly: !(await can(user, caps.readPrivate)), userId: user.id };
}

interface Where {
  sql: string[];
  params: unknown[];
}

function visibleWhere(v: Visibility, statuses: PostStatus[]): Where {
  const sql = [`p.status IN (${statuses.map(() => '?').join(', ')})`];
  const params: unknown[] = [...statuses];
  if (v.ownPrivateOnly && statuses.includes('private')) {
    sql.push("(p.status <> 'private' OR p.author_id = ?)");
    params.push(v.userId ?? 0);
  }
  return { sql, params };
}

/**
 * The rows a user may edit (6.3 `edit_post`), as SQL over `p`, for the search below. It follows mapMetaCap: own posts
 * need edit (edit_published once published or scheduled), other people's need edit_others, plus edit_published and
 * edit_private for those statuses. null means every row of the type.
 */
async function editableWhere(user: User | null, type: string): Promise<Where | null> {
  if (user === null) return { sql: ['0'], params: [] };
  const caps = typeCaps(type);
  const [edit, editPublished, editOthers, editPrivate] = await Promise.all(
    [caps.edit, caps.editPublished, caps.editOthers, caps.editPrivate].map((c) => can(user, c)),
  );
  if (edit && editPublished && editOthers && editPrivate) return null;
  const own: string[] = [];
  if (editPublished) own.push("p.status IN ('published', 'scheduled')");
  if (edit) own.push("p.status NOT IN ('published', 'scheduled')");
  const sql: string[] = [];
  const params: unknown[] = [];
  if (own.length > 0) {
    sql.push(`(p.author_id = ? AND (${own.join(' OR ')}))`);
    params.push(user.id);
  }
  if (editOthers) {
    const others = ['(p.author_id IS NULL OR p.author_id <> ?)'];
    if (!editPublished) others.push("p.status <> 'published'");
    if (!editPrivate) others.push("p.status <> 'private'");
    sql.push(`(${others.join(' AND ')})`);
    params.push(user.id);
  }
  return { sql: [sql.length > 0 ? `(${sql.join(' OR ')})` : '0'], params };
}

function monthRange(month: string): [number, number] {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return [Date.UTC(y, m - 1, 1), Date.UTC(m === 12 ? y + 1 : y, m === 12 ? 0 : m, 1)];
}

/** One page of rows and the total for a list query. */
export async function listPostRows(db: Database, user: User | null, q: ListQuery): Promise<{ rows: PostRow[]; total: number }> {
  if (!getPostType(q.type)) throw new HttpError(404, 'not_found');
  const v = await visibility(user, q.type);
  // "All" leaves the trash out, as the status views do (13.1).
  const wanted = q.status ?? (v.statuses.length > 1 ? v.statuses.filter((s) => s !== 'trash') : v.statuses);
  if (wanted.some((s) => !v.statuses.includes(s))) {
    if (user === null) throw new HttpError(401, 'unauthenticated');
    throw new HttpError(403, 'forbidden');
  }
  const where = visibleWhere(v, wanted);
  where.sql.unshift('p.type = ?');
  where.params.unshift(q.type);
  if (q.lang !== undefined) {
    where.sql.push('p.lang = ?');
    where.params.push(q.lang);
  }
  if (q.author && q.author.length > 0) {
    where.sql.push(`p.author_id IN (${q.author.map(() => '?').join(', ')})`);
    where.params.push(...q.author);
  }
  if (q.term && q.term.length > 0) {
    where.sql.push(`p.id IN (SELECT post_id FROM post_terms WHERE term_id IN (${q.term.map(() => '?').join(', ')}))`);
    where.params.push(...q.term);
  }
  if (q.parent !== undefined) {
    where.sql.push(q.parent === 0 ? 'p.parent_id IS NULL' : 'p.parent_id = ?');
    if (q.parent !== 0) where.params.push(q.parent);
  }
  if (q.sticky !== undefined) {
    where.sql.push('p.sticky = ?');
    where.params.push(q.sticky ? 1 : 0);
  }
  if (q.translationGroup !== undefined) {
    where.sql.push('p.translation_group = ?');
    where.params.push(q.translationGroup);
  }
  if (q.month !== undefined) {
    const [from, to] = monthRange(q.month);
    where.sql.push('COALESCE(p.published_at, p.created_at) >= ? AND COALESCE(p.published_at, p.created_at) < ?');
    where.params.push(from, to);
  }
  let from = 'posts p';
  let rank = '';
  if (q.search !== undefined && q.search.trim() !== '') {
    const match = ftsQuery(q.search);
    if (match === null) return { rows: [], total: 0 };
    from = 'posts_fts JOIN posts p ON p.id = posts_fts.rowid';
    where.sql.push('posts_fts MATCH ?');
    where.params.push(match);
    // A hit or a miss gives the matched words away one by one (the last term is a prefix), so the excerpt and body
    // count only on rows whose text the user may read (6.3 read_post): published or private ones without a
    // password (visibleWhere already limits private rows), or rows they may edit. Other people's drafts, pending,
    // scheduled and trashed posts are listed with their titles, so those match on the title alone.
    const editable = await editableWhere(user, q.type);
    if (editable !== null) {
      where.sql.push(
        `((p.status IN ('published', 'private') AND p.password_hash IS NULL)` +
          ` OR (p.password_hash IS NULL AND p.id IN (SELECT rowid FROM posts_fts WHERE posts_fts MATCH ?))` +
          ` OR ${editable.sql.join(' AND ')})`,
      );
      where.params.push(`{title} : (${match})`, ...editable.params);
    }
    rank = 'bm25(posts_fts, 5.0, 2.0, 1.0, 0.0)';
  }
  const dir = q.order === 'asc' ? 'ASC' : 'DESC';
  const orderBy = q.orderBy ?? (rank !== '' ? 'relevance' : 'date');
  const orderSql: Record<ListOrderBy, string> = {
    date: `COALESCE(p.published_at, p.created_at) ${dir}, p.id ${dir}`,
    title: `p.title COLLATE NOCASE ${dir}, p.id ${dir}`,
    modified: `p.updated_at ${dir}, p.id ${dir}`,
    menu_order: `p.menu_order ${dir === 'DESC' && q.order === undefined ? 'ASC' : dir}, p.title COLLATE NOCASE ASC, p.id ASC`,
    id: `p.id ${dir}`,
    relevance: rank !== '' ? `${rank} ASC, p.id DESC` : `COALESCE(p.published_at, p.created_at) ${dir}, p.id ${dir}`,
  };
  const whereSql = where.sql.join(' AND ');
  const run = (): { rows: PostRow[]; total: number } => {
    const total = (db.prepare(`SELECT COUNT(*) AS n FROM ${from} WHERE ${whereSql}`).get(...where.params) as { n: number }).n;
    const rows = db
      .prepare(`SELECT p.* FROM ${from} WHERE ${whereSql} ORDER BY ${orderSql[orderBy]} LIMIT ? OFFSET ?`)
      .all(...where.params, q.perPage, (q.page - 1) * q.perPage) as PostRow[];
    return { rows, total };
  };
  if (rank === '') return run();
  try {
    return run();
  } catch (_e) {
    // A search FTS5 still refuses finds nothing, as on the site (13.8).
    return { rows: [], total: 0 };
  }
}

/** The counts of the status views (13.1): All, Mine and one per status the user may list. */
export async function statusCounts(db: Database, user: User, type: string, lang: string | undefined): Promise<StatusCounts> {
  const v = await visibility(user, type);
  const counts: StatusCounts = { all: 0, mine: 0, 'auto-draft': 0, draft: 0, pending: 0, scheduled: 0, published: 0, private: 0, trash: 0 };
  const where = visibleWhere(v, v.statuses);
  where.sql.unshift('p.type = ?');
  where.params.unshift(type);
  if (lang !== undefined) {
    where.sql.push('p.lang = ?');
    where.params.push(lang);
  }
  const rows = db
    .prepare(
      `SELECT p.status, COUNT(*) AS n, SUM(CASE WHEN p.author_id = ? THEN 1 ELSE 0 END) AS mine
         FROM posts p WHERE ${where.sql.join(' AND ')} GROUP BY p.status`,
    )
    .all(user.id, ...where.params) as { status: PostStatus; n: number; mine: number }[];
  for (const r of rows) {
    counts[r.status] = r.n;
    if (r.status !== 'trash') {
      counts.all += r.n;
      counts.mine += r.mine;
    }
  }
  return counts;
}
