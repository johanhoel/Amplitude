// Post paths and links (PLAN 5.4 permalink_structure, 8.2, 11.8). The posts API puts them in `link`, the save
// pipeline compares them before and after a save for `old_paths` (5.1) and `post.path_changed` (9.7), and the site
// router (W6) builds the same paths when it resolves a request.
import type { Database } from 'better-sqlite3';
import { getOption } from '../db/options.js';
import { siteUrl } from '../runtime/context.js';
import { getPostType } from './post-types.js';

/** What a path needs from a `posts` row. */
export interface PathRow {
  id: number;
  type: string;
  status: string;
  lang: string;
  slug: string;
  parent_id: number | null;
  published_at: number | null;
  created_at: number;
  translation_group: string;
}

/** Statuses whose posts have their pretty path; the others are reached by `?p=<id>` (8.2 step 2). */
const ROUTED = new Set(['published', 'scheduled', 'private']);
const MAX_PARENTS = 20;

/** The URL prefix of a content language: '' for the default language, else '/<url_prefix>' (11.8). */
export function languagePrefix(db: Database, lang: string): string {
  const def = getOption<string>(db, 'default_language', 'en');
  if (lang === def) return '';
  const row = db.prepare('SELECT url_prefix FROM languages WHERE code = ?').get(lang) as { url_prefix: string } | undefined;
  return row && row.url_prefix !== '' ? `/${row.url_prefix}` : '';
}

function dateParts(ms: number, timeZone: string): { year: string; month: string; day: string } {
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(ms);
  } catch (_e) {
    parts = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(ms);
  }
  const get = (type: string): string => parts.find((p) => p.type === type)?.value ?? '';
  return { year: get('year'), month: get('month'), day: get('day') };
}

/** The slugs of a post and its parents, top first. */
function parentChain(db: Database, row: PathRow): string[] {
  const chain = [row.slug || String(row.id)];
  const seen = new Set<number>([row.id]);
  let parent = row.parent_id;
  const get = db.prepare('SELECT id, slug, parent_id FROM posts WHERE id = ?');
  while (parent !== null && !seen.has(parent) && chain.length <= MAX_PARENTS) {
    seen.add(parent);
    const p = get.get(parent) as { id: number; slug: string; parent_id: number | null } | undefined;
    if (!p) break;
    chain.unshift(p.slug || String(p.id));
    parent = p.parent_id;
  }
  return chain;
}

/** The slug path of the post's first category, with its parents (`%category%`). */
function categoryPath(db: Database, postId: number): string {
  const first = db
    .prepare(
      `SELECT t.id FROM post_terms pt JOIN terms t ON t.id = pt.term_id
        WHERE pt.post_id = ? AND t.taxonomy = 'category' ORDER BY t.id LIMIT 1`,
    )
    .get(postId) as { id: number } | undefined;
  let id: number | null = first?.id ?? getOption<number | null>(db, 'default_category', null);
  const slugs: string[] = [];
  const seen = new Set<number>();
  const get = db.prepare('SELECT slug, parent_id FROM terms WHERE id = ?');
  while (id !== null && !seen.has(id) && slugs.length <= MAX_PARENTS) {
    seen.add(id);
    const term = get.get(id) as { slug: string; parent_id: number | null } | undefined;
    if (!term) break;
    slugs.unshift(term.slug);
    id = term.parent_id;
  }
  return slugs.length > 0 ? slugs.join('/') : 'uncategorized';
}

/** The structure's trailing slash decides every path's (8.2). */
function trailing(structure: string, path: string): string {
  const slash = structure.endsWith('/');
  if (slash) return path.endsWith('/') ? path : `${path}/`;
  return path.length > 1 && path.endsWith('/') ? path.slice(0, -1) : path;
}

/**
 * The site path of a post, with its language prefix: '/2026/12/harbour-days/', '/about/team/', '/' for the front
 * page, and '/?p=<id>' for posts that have no public address yet (drafts, pending, auto-drafts and the trash).
 */
export function postPath(db: Database, row: PathRow): string {
  const prefix = languagePrefix(db, row.lang);
  if (!ROUTED.has(row.status)) return `${prefix}/?p=${row.id}`;
  const structure = getOption<string>(db, 'permalink_structure', '/%year%/%monthnum%/%postname%/');
  const frontPage = getOption<string>(db, 'front_page', 'posts') === 'page';
  if (frontPage && row.type === 'page' && getOption<string | null>(db, 'front_page_group', null) === row.translation_group) {
    return `${prefix}/`;
  }
  const type = getPostType(row.type);
  if (row.type === 'post') {
    const when = row.published_at ?? row.created_at;
    const tz = getOption<string>(db, 'timezone', 'UTC');
    const d = dateParts(when, typeof tz === 'string' && tz !== '' ? tz : 'UTC');
    const path = structure
      .replace(/%year%/g, d.year)
      .replace(/%monthnum%/g, d.month)
      .replace(/%day%/g, d.day)
      .replace(/%post_id%/g, String(row.id))
      .replace(/%postname%/g, row.slug || String(row.id))
      .replace(/%category%/g, () => categoryPath(db, row.id));
    return `${prefix}${trailing(structure, path.startsWith('/') ? path : `/${path}`)}`;
  }
  const chain = type?.hierarchical ? parentChain(db, row) : [row.slug || String(row.id)];
  const base = row.type === 'page' || !type?.rewrite.slug ? '' : `/${type.rewrite.slug}`;
  return `${prefix}${trailing(structure, `${base}/${chain.join('/')}/`)}`;
}

/** The absolute address of a post: the site origin and its path. */
export function postLink(db: Database, row: PathRow): string {
  return `${siteUrl(db) ?? ''}${postPath(db, row)}`;
}
