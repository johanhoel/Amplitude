// `posts` rows and the REST shapes of PLAN 7.3 built from them (Post, PostSummary), with the author name, terms,
// translations and the lock filled in by one query each for a whole page of rows.
import type { Database } from 'better-sqlite3';
import type { CapPost } from '@folio/shared/caps';
import type { Post, PostSummary } from '@folio/shared/hooks';
import type { FolioDoc, PostStatus } from '@folio/shared/schema';
import { applyFilters, hasHook } from '../runtime/hooks.js';
import { postLink, type PathRow } from './permalink.js';
import { getPostType } from './post-types.js';

/** A `posts` row (5.1). */
export interface PostRow extends PathRow {
  status: PostStatus;
  translated_from: number | null;
  translated_from_rev: number | null;
  translated_from_hash: string | null;
  content_hash: string;
  author_id: number | null;
  menu_order: number;
  title: string;
  excerpt: string;
  doc: string;
  content_text: string;
  featured_media_id: number | null;
  layout: string;
  password_hash: string | null;
  comment_status: 'open' | 'closed';
  sticky: number;
  comment_count: number;
  version: number;
  updated_at: number;
  trashed_at: number | null;
  trash_prev_status: PostStatus | null;
}

export const EMPTY_DOC: FolioDoc = { v: 1, blocks: [] };

export function getPostRow(db: Database, id: number): PostRow | undefined {
  return db.prepare('SELECT * FROM posts WHERE id = ?').get(id) as PostRow | undefined;
}

/** The stored post as the capability checks see it (14.4: object checks use the stored row). */
export function capPostOf(row: Pick<PostRow, 'type' | 'status' | 'author_id'>): CapPost {
  const type = getPostType(row.type);
  const cap: CapPost = { type: row.type, status: row.status, authorId: row.author_id };
  if (type) {
    cap.capabilityType = type.capabilityType;
    cap.publicType = type.public;
  }
  return cap;
}

export function parseDoc(json: string): FolioDoc {
  try {
    const doc = JSON.parse(json) as FolioDoc;
    return doc && Array.isArray(doc.blocks) ? doc : EMPTY_DOC;
  } catch (_e) {
    return EMPTY_DOC;
  }
}

/** Every post_meta value of a post, parsed. */
export function readMeta(db: Database, postId: number): Record<string, unknown> {
  const rows = db.prepare('SELECT key, value FROM post_meta WHERE post_id = ? ORDER BY key').all(postId) as {
    key: string;
    value: string;
  }[];
  const out: Record<string, unknown> = {};
  for (const r of rows) {
    try {
      out[r.key] = JSON.parse(r.value) as unknown;
    } catch (_e) {
      out[r.key] = null;
    }
  }
  return out;
}

interface Extras {
  authorNames: Map<number, string>;
  terms: Map<number, Record<string, number[]>>;
  translations: Map<number, PostSummary['translations']>;
  outdated: Map<number, boolean>;
  locks: Map<number, { id: number; name: string }>;
}

function placeholders(n: number): string {
  return Array.from({ length: n }, () => '?').join(', ');
}

/** Author names, terms, translations and locks for a set of rows. */
function extrasFor(db: Database, rows: readonly PostRow[], now: number): Extras {
  const ids = rows.map((r) => r.id);
  const extras: Extras = { authorNames: new Map(), terms: new Map(), translations: new Map(), outdated: new Map(), locks: new Map() };
  if (ids.length === 0) return extras;

  const authorIds = [...new Set(rows.map((r) => r.author_id).filter((a): a is number => a !== null))];
  if (authorIds.length > 0) {
    const authors = db.prepare(`SELECT id, display_name FROM users WHERE id IN (${placeholders(authorIds.length)})`).all(...authorIds) as {
      id: number;
      display_name: string;
    }[];
    for (const a of authors) extras.authorNames.set(a.id, a.display_name);
  }

  const termRows = db
    .prepare(
      `SELECT pt.post_id, t.taxonomy, t.id FROM post_terms pt JOIN terms t ON t.id = pt.term_id
        WHERE pt.post_id IN (${placeholders(ids.length)}) ORDER BY t.id`,
    )
    .all(...ids) as { post_id: number; taxonomy: string; id: number }[];
  for (const r of termRows) {
    const byTax = extras.terms.get(r.post_id) ?? {};
    (byTax[r.taxonomy] ??= []).push(r.id);
    extras.terms.set(r.post_id, byTax);
  }

  const groups = [...new Set(rows.map((r) => r.translation_group))];
  const members = db
    .prepare(
      `SELECT id, lang, status, translation_group, translated_from, translated_from_hash, content_hash FROM posts
        WHERE translation_group IN (${placeholders(groups.length)}) AND status NOT IN ('auto-draft', 'trash')
        ORDER BY lang`,
    )
    .all(...groups) as {
    id: number;
    lang: string;
    status: PostStatus;
    translation_group: string;
    translated_from: number | null;
    translated_from_hash: string | null;
    content_hash: string;
  }[];
  const hashOf = new Map(members.map((m) => [m.id, m.content_hash]));
  const sourceHash = (id: number): string | undefined => {
    if (hashOf.has(id)) return hashOf.get(id);
    const row = db.prepare('SELECT content_hash FROM posts WHERE id = ?').get(id) as { content_hash: string } | undefined;
    if (row) hashOf.set(id, row.content_hash);
    return row?.content_hash;
  };
  const isOutdated = (m: { translated_from: number | null; translated_from_hash: string | null }): boolean => {
    if (m.translated_from === null || m.translated_from_hash === null) return false;
    const hash = sourceHash(m.translated_from);
    return hash !== undefined && hash !== m.translated_from_hash;
  };
  for (const row of rows) {
    extras.outdated.set(row.id, isOutdated(row));
    const list = members
      .filter((m) => m.translation_group === row.translation_group && m.id !== row.id)
      .map((m) => ({ lang: m.lang, postId: m.id, status: m.status, outdated: isOutdated(m) }));
    extras.translations.set(row.id, list);
  }

  const locks = db
    .prepare(
      `SELECT l.post_id, u.id, u.display_name FROM post_locks l JOIN users u ON u.id = l.user_id
        WHERE l.post_id IN (${placeholders(ids.length)}) AND l.expires_at > ?`,
    )
    .all(...ids, now) as { post_id: number; id: number; display_name: string }[];
  for (const l of locks) extras.locks.set(l.post_id, { id: l.id, name: l.display_name });
  return extras;
}

function summaryOf(db: Database, row: PostRow, extras: Extras): PostSummary {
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
    authorName: row.author_id === null ? '' : (extras.authorNames.get(row.author_id) ?? ''),
    parentId: row.parent_id,
    menuOrder: row.menu_order,
    featuredMediaId: row.featured_media_id,
    sticky: row.sticky === 1,
    hasPassword: row.password_hash !== null,
    commentCount: row.comment_count,
    publishedAt: row.published_at,
    updatedAt: row.updated_at,
    version: row.version,
    terms: extras.terms.get(row.id) ?? {},
    translations: extras.translations.get(row.id) ?? [],
    lockedBy: extras.locks.get(row.id) ?? null,
  };
}

/** The `post.permalink` filter (9.7) over each summary's link, when anything listens. */
async function filterLinks<T extends PostSummary>(items: T[]): Promise<T[]> {
  if (!hasHook('post.permalink')) return items;
  for (const item of items) {
    const link = await applyFilters('post.permalink', item.link, { post: item, lang: item.lang });
    if (typeof link === 'string') item.link = link;
  }
  return items;
}

/** PostSummary rows for a list (7.3), in the order given. */
export async function toSummaries(db: Database, rows: readonly PostRow[], now = Date.now()): Promise<PostSummary[]> {
  const extras = extrasFor(db, rows, now);
  return filterLinks(rows.map((row) => summaryOf(db, row, extras)));
}

/** The full Post of 7.3. */
export async function toPost(db: Database, row: PostRow, now = Date.now()): Promise<Post> {
  const extras = extrasFor(db, [row], now);
  const post: Post = {
    ...summaryOf(db, row, extras),
    excerpt: row.excerpt,
    doc: parseDoc(row.doc),
    layout: row.layout,
    commentStatus: row.comment_status,
    meta: readMeta(db, row.id),
    translatedFrom: row.translated_from,
    outdated: extras.outdated.get(row.id) ?? false,
    createdAt: row.created_at,
  };
  const [filtered] = await filterLinks([post]);
  return filtered ?? post;
}

/** A post loaded by id, or undefined. */
export async function loadPost(db: Database, id: number): Promise<Post | undefined> {
  const row = getPostRow(db, id);
  return row ? toPost(db, row) : undefined;
}
