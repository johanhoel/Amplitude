// Post queries for the site, blocks and plugins (PLAN 3.5, 7.3, 8.3): api.posts.query calls this too. Synchronous,
// because blocks query during render (4.7 `ctx.data.posts`). Which posts a user may read is decided per type and
// status by the `read_post` rule of 6.3, written into the SQL so paging and totals stay right.
import type { Database } from 'better-sqlite3';
import { can as canSync, type CapPost } from '@folio/shared/caps';
import type { Post, PostSummary, User } from '@folio/shared/hooks';
import type { PostQuery } from '@folio/shared/render';
import { POST_STATUSES, type PostStatus } from '@folio/shared/schema';
import { postLink } from '../content/permalink.js';
import { getPostType } from '../content/post-types.js';
import { parseDoc, readMeta, type PostRow } from '../content/rows.js';
import { ftsQuery } from '../content/search.js';
import { getOption } from '../db/options.js';
import { runtimeDb } from '../runtime/context.js';

const MAX_LIMIT = 100;
const MAX_IDS = 500;

type Access = 'all' | 'own' | 'none';

function capUser(user: User | null): { id: number; role: User['role'] } | null {
  return user ? { id: user.id, role: user.role } : null;
}

function capPostOf(type: string, status: PostStatus, authorId: number | null): CapPost {
  const def = getPostType(type);
  const p: CapPost = { type, status, authorId };
  if (def) {
    p.capabilityType = def.capabilityType;
    p.publicType = def.public;
  }
  return p;
}

/** Whether a user may read every post of a type and status, only their own, or none (6.3 `read_post`). */
export function statusAccess(user: User | null, type: string, status: PostStatus): Access {
  const u = capUser(user);
  if (canSync(u, 'read_post', capPostOf(type, status, -1))) return 'all';
  if (user && canSync(u, 'read_post', capPostOf(type, status, user.id))) return 'own';
  return 'none';
}

/** `read_post` on a stored row, for the site router and render-page (14.4: checks use the stored row). */
export function canReadRow(row: Pick<PostRow, 'type' | 'status' | 'author_id'>, user: User | null): boolean {
  if (!getPostType(row.type)) return false;
  return canSync(capUser(user), 'read_post', capPostOf(row.type, row.status, row.author_id));
}

function list<T>(v: T | T[] | undefined): T[] {
  return v === undefined ? [] : Array.isArray(v) ? v : [v];
}

function placeholders(n: number): string {
  return Array.from({ length: n }, () => '?').join(', ');
}

/** The UTC instant of a wall-clock time in a timezone ('UTC' when Intl does not know it). */
export function zonedTime(year: number, month: number, day: number, timeZone: string): number {
  const guess = Date.UTC(year, month - 1, day);
  const offsetAt = (ms: number): number => {
    let parts: Intl.DateTimeFormatPart[];
    try {
      parts = new Intl.DateTimeFormat('en-US', {
        timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
      }).formatToParts(ms);
    } catch (_e) {
      return 0;
    }
    const get = (t: Intl.DateTimeFormatPartTypes): number => Number(parts.find((p) => p.type === t)?.value ?? '0');
    return Date.UTC(get('year'), get('month') - 1, get('day'), get('hour') % 24, get('minute'), get('second')) - ms;
  };
  const first = guess - offsetAt(guess);
  return guess - offsetAt(first);
}

/** [start, end) in ms of a year, month or day of the site's calendar. */
function dateRange(q: PostQuery, timeZone: string): [number, number] | null {
  if (q.year === undefined) return null;
  const y = q.year;
  if (q.month === undefined) return [zonedTime(y, 1, 1, timeZone), zonedTime(y + 1, 1, 1, timeZone)];
  const m = q.month;
  if (q.day === undefined) return [zonedTime(y, m, 1, timeZone), zonedTime(m === 12 ? y + 1 : y, m === 12 ? 1 : m + 1, 1, timeZone)];
  const start = zonedTime(y, m, q.day, timeZone);
  const next = new Date(Date.UTC(y, m - 1, q.day + 1));
  return [start, zonedTime(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate(), timeZone)];
}

export interface QueryDefaults {
  /** The language rendered; queries without `lang` use it. */
  lang?: string;
}

/**
 * The rows of a query that `user` may read and the total that match, before `limit` and `offset`. Unknown types
 * and statuses match nothing. Password-protected posts never match a search, so their text cannot be probed.
 */
export function queryRows(db: Database, q: PostQuery, user: User | null, defaults: QueryDefaults = {}): { rows: PostRow[]; total: number } {
  const types = list(q.type ?? 'post').filter((t) => typeof t === 'string' && getPostType(t) !== undefined);
  const statuses = list(q.status ?? 'published').filter((s) => (POST_STATUSES as readonly string[]).includes(s));
  if (types.length === 0 || statuses.length === 0) return { rows: [], total: 0 };

  const visible: string[] = [];
  const params: unknown[] = [];
  for (const type of types) {
    const all = statuses.filter((s) => statusAccess(user, type, s) === 'all');
    const own = statuses.filter((s) => statusAccess(user, type, s) === 'own');
    if (all.length > 0) {
      visible.push(`(p.type = ? AND p.status IN (${placeholders(all.length)}))`);
      params.push(type, ...all);
    }
    if (own.length > 0 && user) {
      visible.push(`(p.type = ? AND p.status IN (${placeholders(own.length)}) AND p.author_id = ?)`);
      params.push(type, ...own, user.id);
    }
  }
  if (visible.length === 0) return { rows: [], total: 0 };
  const where = [`(${visible.join(' OR ')})`];

  const lang = q.lang ?? defaults.lang ?? getOption<string>(db, 'default_language', 'en');
  where.push('p.lang = ?');
  params.push(lang);
  if (q.ids !== undefined) {
    const ids = q.ids.filter((n) => Number.isInteger(n)).slice(0, MAX_IDS);
    if (ids.length === 0) return { rows: [], total: 0 };
    where.push(`p.id IN (${placeholders(ids.length)})`);
    params.push(...ids);
  }
  if (q.groups !== undefined) {
    const groups = q.groups.filter((g) => typeof g === 'string').slice(0, MAX_IDS);
    if (groups.length === 0) return { rows: [], total: 0 };
    where.push(`p.translation_group IN (${placeholders(groups.length)})`);
    params.push(...groups);
  }
  const exclude = (q.exclude ?? []).filter((n) => Number.isInteger(n)).slice(0, MAX_IDS);
  if (exclude.length > 0) {
    where.push(`p.id NOT IN (${placeholders(exclude.length)})`);
    params.push(...exclude);
  }
  if (q.slug !== undefined) {
    where.push('p.slug = ?');
    params.push(q.slug);
  }
  if (q.parentId !== undefined) {
    if (q.parentId === null) where.push('p.parent_id IS NULL');
    else {
      where.push('p.parent_id = ?');
      params.push(q.parentId);
    }
  }
  const authors = list(q.authorId).filter((n) => Number.isInteger(n));
  if (authors.length > 0) {
    where.push(`p.author_id IN (${placeholders(authors.length)})`);
    params.push(...authors);
  }
  for (const term of q.terms ?? []) {
    const ids = term.ids.filter((n) => Number.isInteger(n)).slice(0, MAX_IDS);
    if (ids.length === 0) continue;
    const sub = `SELECT pt.post_id FROM post_terms pt JOIN terms t ON t.id = pt.term_id WHERE t.taxonomy = ? AND pt.term_id IN (${placeholders(ids.length)})`;
    if (term.op === 'not') {
      where.push(`p.id NOT IN (${sub})`);
      params.push(term.taxonomy, ...ids);
    } else if (term.op === 'and') {
      where.push(`p.id IN (${sub} GROUP BY pt.post_id HAVING COUNT(DISTINCT pt.term_id) = ?)`);
      params.push(term.taxonomy, ...ids, new Set(ids).size);
    } else {
      where.push(`p.id IN (${sub})`);
      params.push(term.taxonomy, ...ids);
    }
  }
  const range = dateRange(q, getOption<string>(db, 'timezone', 'UTC') || 'UTC');
  if (range) {
    where.push('COALESCE(p.published_at, p.created_at) >= ? AND COALESCE(p.published_at, p.created_at) < ?');
    params.push(range[0], range[1]);
  }

  let from = 'posts p';
  let rank: string | null = null;
  if (q.search !== undefined && q.search.trim() !== '') {
    const match = ftsQuery(q.search);
    if (match === null) return { rows: [], total: 0 };
    from = 'posts_fts JOIN posts p ON p.id = posts_fts.rowid';
    where.push('posts_fts MATCH ?', 'p.password_hash IS NULL');
    params.push(match);
    rank = 'bm25(posts_fts, 5.0, 2.0, 1.0, 0.0)';
  }

  const dir = q.order === 'asc' ? 'ASC' : 'DESC';
  const orderBy = q.orderBy ?? (rank !== null ? 'relevance' : 'date');
  const orders: Record<NonNullable<PostQuery['orderBy']>, string> = {
    date: `COALESCE(p.published_at, p.created_at) ${dir}, p.id ${dir}`,
    title: `p.title COLLATE NOCASE ${dir}, p.id ${dir}`,
    modified: `p.updated_at ${dir}, p.id ${dir}`,
    menu_order: `p.menu_order ${q.order === 'desc' ? 'DESC' : 'ASC'}, p.title COLLATE NOCASE ASC, p.id ASC`,
    relevance: rank !== null ? `${rank} ASC, p.id DESC` : `COALESCE(p.published_at, p.created_at) DESC, p.id DESC`,
    id: `p.id ${dir}`,
  };
  const order = `${q.stickyFirst ? 'p.sticky DESC, ' : ''}${orders[orderBy] ?? orders.date}`;
  const perPage = getOption<number>(db, 'posts_per_page', 10);
  const limit = Math.min(MAX_LIMIT, Math.max(1, Math.trunc(q.limit ?? (typeof perPage === 'number' ? perPage : 10))));
  const offset = Math.max(0, Math.trunc(q.offset ?? 0));
  const whereSql = where.join(' AND ');
  try {
    const total = (db.prepare(`SELECT COUNT(*) AS n FROM ${from} WHERE ${whereSql}`).get(...params) as { n: number }).n;
    const rows = db.prepare(`SELECT p.* FROM ${from} WHERE ${whereSql} ORDER BY ${order} LIMIT ? OFFSET ?`).all(...params, limit, offset) as PostRow[];
    return { rows, total };
  } catch (e) {
    // A search FTS5 still refuses finds nothing (13.8); anything else is a bug and is thrown.
    if (rank !== null) return { rows: [], total: 0 };
    throw e;
  }
}

/** Posts built from rows, synchronously: author names, terms and translations by one query each. */
export function rowsToPosts(db: Database, rows: readonly PostRow[]): Post[] {
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.id);
  const authorIds = [...new Set(rows.map((r) => r.author_id).filter((a): a is number => a !== null))];
  const authors = new Map<number, string>();
  if (authorIds.length > 0) {
    for (const a of db.prepare(`SELECT id, display_name FROM users WHERE id IN (${placeholders(authorIds.length)})`).all(...authorIds) as {
      id: number;
      display_name: string;
    }[]) {
      authors.set(a.id, a.display_name);
    }
  }
  const terms = new Map<number, Record<string, number[]>>();
  for (const r of db
    .prepare(`SELECT pt.post_id, t.taxonomy, t.id FROM post_terms pt JOIN terms t ON t.id = pt.term_id WHERE pt.post_id IN (${placeholders(ids.length)}) ORDER BY t.id`)
    .all(...ids) as { post_id: number; taxonomy: string; id: number }[]) {
    const byTax = terms.get(r.post_id) ?? {};
    (byTax[r.taxonomy] ??= []).push(r.id);
    terms.set(r.post_id, byTax);
  }
  const groups = [...new Set(rows.map((r) => r.translation_group))];
  const members = db
    .prepare(
      `SELECT id, lang, status, translation_group FROM posts WHERE translation_group IN (${placeholders(groups.length)})
        AND status NOT IN ('auto-draft', 'trash') ORDER BY lang`,
    )
    .all(...groups) as { id: number; lang: string; status: PostStatus; translation_group: string }[];
  return rows.map((row) => {
    const translations: PostSummary['translations'] = members
      .filter((m) => m.translation_group === row.translation_group && m.id !== row.id)
      .map((m) => ({ lang: m.lang, postId: m.id, status: m.status, outdated: false }));
    return {
      id: row.id,
      type: row.type,
      status: row.status,
      lang: row.lang,
      translationGroup: row.translation_group,
      title: row.title,
      slug: row.slug,
      link: postLink(db, row),
      authorId: row.author_id,
      authorName: row.author_id === null ? '' : (authors.get(row.author_id) ?? ''),
      parentId: row.parent_id,
      menuOrder: row.menu_order,
      featuredMediaId: row.featured_media_id,
      sticky: row.sticky === 1,
      hasPassword: row.password_hash !== null,
      commentCount: row.comment_count,
      publishedAt: row.published_at,
      updatedAt: row.updated_at,
      version: row.version,
      terms: terms.get(row.id) ?? {},
      translations,
      lockedBy: null,
      excerpt: row.excerpt,
      doc: parseDoc(row.doc),
      layout: row.layout,
      commentStatus: row.comment_status,
      meta: readMeta(db, row.id),
      translatedFrom: row.translated_from,
      outdated: false,
      createdAt: row.created_at,
    };
  });
}

/** The posts `user` may read that match `q`, and how many match in all (3.5). */
export function queryPosts(q: PostQuery, user: User | null): { posts: Post[]; total: number } {
  const db = runtimeDb();
  const { rows, total } = queryRows(db, q, user);
  return { posts: rowsToPosts(db, rows), total };
}
