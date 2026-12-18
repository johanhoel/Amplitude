// Post slugs (PLAN 11.5, 5.1, 8.2): cleaned per language with slugify, unique per type, language and parent among
// posts that are not auto-drafts or in the trash, and kept off the reserved first path segments. With the
// permalink structure `/%postname%/`, posts and top-level pages share one namespace. Clashes get -2, -3.
import type { Database } from 'better-sqlite3';
import { slugify } from '@folio/shared/lang';
import { getOption } from '../db/options.js';
import { allPostTypes } from './post-types.js';

export const SLUG_MAX = 200;

/** First path segments no slug, prefix or base may use (8.2). */
export const RESERVED_SEGMENTS: readonly string[] = [
  'admin', 'api', 'install', 'login', 'logout', 'feed', 'comments', 'category', 'tag', 'author', 'search', 'page',
  'uploads', 'themes', 'plugins', '_folio', 'x', 'preview', 'healthz', 'sitemap.xml', 'robots.txt',
];

export interface SlugScope {
  type: string;
  lang: string;
  parentId: number | null;
  /** The post being saved, which never clashes with itself. */
  excludeId?: number | null;
}

/** The slug of typed text in a language, cut to SLUG_MAX characters. '' when nothing is left. */
export function cleanSlug(text: string, lang: string): string {
  return slugify(text, lang).slice(0, SLUG_MAX).replace(/-+$/, '');
}

/** True when the permalink structure is `/%postname%/`, so a post's path is its slug alone. */
function postnameOnly(db: Database): boolean {
  const structure = getOption<string>(db, 'permalink_structure', '/%year%/%monthnum%/%postname%/');
  return structure.replace(/\/+$/, '') === '/%postname%';
}

/** Words a slug at the first path segment may not be: the reserved list, bases, prefixes and type rewrites. */
function reservedFirstSegments(db: Database): Set<string> {
  const out = new Set(RESERVED_SEGMENTS);
  for (const name of ['category_base', 'tag_base']) {
    const base = getOption<string>(db, name, '');
    if (typeof base === 'string' && base !== '') out.add(base);
  }
  const prefixes = db.prepare("SELECT url_prefix FROM languages WHERE url_prefix <> ''").all() as { url_prefix: string }[];
  for (const p of prefixes) out.add(p.url_prefix);
  for (const t of allPostTypes()) if (t.rewrite.slug !== '') out.add(t.rewrite.slug);
  return out;
}

/** True when another live post already uses `slug` where this post would, or the slug is reserved there. */
export function slugTaken(db: Database, scope: SlugScope, slug: string): boolean {
  const exclude = scope.excludeId ?? 0;
  const same = db
    .prepare(
      `SELECT 1 FROM posts WHERE type = ? AND lang = ? AND IFNULL(parent_id, 0) = ? AND slug = ?
         AND status NOT IN ('auto-draft', 'trash') AND id <> ? LIMIT 1`,
    )
    .get(scope.type, scope.lang, scope.parentId ?? 0, slug, exclude);
  if (same !== undefined) return true;
  const topLevelPage = scope.type === 'page' && scope.parentId === null;
  const shared = postnameOnly(db);
  const firstSegment = topLevelPage || (scope.type === 'post' && shared);
  if (firstSegment && reservedFirstSegments(db).has(slug)) return true;
  if (shared && (topLevelPage || scope.type === 'post')) {
    const other = scope.type === 'post' ? "type = 'page' AND parent_id IS NULL" : "type = 'post'";
    const clash = db
      .prepare(
        `SELECT 1 FROM posts WHERE ${other} AND lang = ? AND slug = ?
           AND status NOT IN ('auto-draft', 'trash') AND id <> ? LIMIT 1`,
      )
      .get(scope.lang, slug, exclude);
    if (clash !== undefined) return true;
  }
  return false;
}

/** `base` when it is free, else `base-2`, `base-3`, ... (11.5). */
export function uniqueSlug(db: Database, scope: SlugScope, base: string): string {
  if (!slugTaken(db, scope, base)) return base;
  for (let n = 2; n < 10_000; n++) {
    const suffix = `-${n}`;
    const candidate = `${base.slice(0, SLUG_MAX - suffix.length).replace(/-+$/, '')}${suffix}`;
    if (!slugTaken(db, scope, candidate)) return candidate;
  }
  return `${base.slice(0, SLUG_MAX - 14)}-${Date.now()}`;
}
