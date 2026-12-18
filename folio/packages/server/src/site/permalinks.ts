// Site paths (PLAN 8.2, 5.4 permalink_structure): the post structure compiled to a regex once per change, the
// trailing slash rule, and the paths of archives, pagination and search. Post paths themselves come from
// content/permalink.ts (W4), so the router and the posts API build the same URLs.
import type { Database } from 'better-sqlite3';
import { getOption } from '../db/options.js';

/** First path segments no slug, prefix or base may use (8.2). */
export const RESERVED_SEGMENTS: readonly string[] = [
  'admin', 'api', 'install', 'login', 'logout', 'feed', 'comments', 'category', 'tag', 'author', 'search', 'page',
  'uploads', 'themes', 'plugins', '_folio', 'x', 'preview', 'healthz', 'sitemap.xml', 'robots.txt',
];

export interface StructureMatch {
  year?: number;
  month?: number;
  day?: number;
  slug?: string;
  id?: number;
  category?: string;
}

interface Compiled {
  structure: string;
  re: RegExp;
  names: string[];
}

const TOKENS: Record<string, string> = {
  '%year%': '(\\d{4})',
  '%monthnum%': '(\\d{2})',
  '%day%': '(\\d{2})',
  '%postname%': '([^/]+)',
  '%post_id%': '(\\d+)',
  '%category%': '(.+?)',
};

let compiled: Compiled | null = null;

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** The structure as a regex over a path without its trailing slash, and the token names in order. */
export function compileStructure(structure: string): Compiled {
  if (compiled?.structure === structure) return compiled;
  const trimmed = structure.length > 1 ? structure.replace(/\/+$/, '') : structure;
  const names: string[] = [];
  let source = '';
  let rest = trimmed;
  while (rest.length > 0) {
    const m = /%[a-z_]+%/.exec(rest);
    if (!m) {
      source += escapeRe(rest);
      break;
    }
    source += escapeRe(rest.slice(0, m.index));
    const token = TOKENS[m[0]];
    source += token ?? '([^/]+)';
    names.push(m[0].slice(1, -1));
    rest = rest.slice(m.index + m[0].length);
  }
  compiled = { structure, re: new RegExp(`^${source.startsWith('/') ? '' : '/'}${source}$`), names };
  return compiled;
}

/** What a path says about a post under the structure, or null when it does not fit. */
export function matchStructure(structure: string, path: string): StructureMatch | null {
  const c = compileStructure(structure);
  const trimmed = path.length > 1 ? path.replace(/\/+$/, '') : path;
  const m = c.re.exec(trimmed);
  if (!m) return null;
  const out: StructureMatch = {};
  c.names.forEach((name, i) => {
    const v = m[i + 1] ?? '';
    if (name === 'year') out.year = Number(v);
    else if (name === 'monthnum') out.month = Number(v);
    else if (name === 'day') out.day = Number(v);
    else if (name === 'postname') out.slug = v;
    else if (name === 'post_id') out.id = Number(v);
    else if (name === 'category') out.category = v;
  });
  if (out.slug === undefined && out.id === undefined) return null;
  return out;
}

export function permalinkStructure(db: Database): string {
  const s = getOption<string>(db, 'permalink_structure', '/%year%/%monthnum%/%postname%/');
  return typeof s === 'string' && s.startsWith('/') ? s : '/%year%/%monthnum%/%postname%/';
}

/** True when the structure ends with a slash, so every site path does (8.2). */
export function slashPaths(db: Database): boolean {
  return permalinkStructure(db).endsWith('/');
}

/** A path in the site's trailing slash form; '/' stays '/'. */
export function withTrailing(path: string, slash: boolean): string {
  if (path === '/' || path === '') return '/';
  if (slash) return path.endsWith('/') ? path : `${path}/`;
  return path.replace(/\/+$/, '');
}

/** Page `n` of a list at `base` ('/' gives '/page/2/'); page 1 is the base itself. */
export function pagedPath(base: string, n: number, slash: boolean): string {
  if (n <= 1) return withTrailing(base, slash);
  const root = base.replace(/\/+$/, '');
  return withTrailing(`${root}/page/${n}`, slash);
}

export function authorPath(prefix: string, nicename: string, slash: boolean): string {
  return withTrailing(`${prefix}/author/${encodeURIComponent(nicename)}`, slash);
}

export function datePath(prefix: string, slash: boolean, year: number, month?: number, day?: number): string {
  let path = `${prefix}/${String(year).padStart(4, '0')}`;
  if (month !== undefined) path += `/${String(month).padStart(2, '0')}`;
  if (month !== undefined && day !== undefined) path += `/${String(day).padStart(2, '0')}`;
  return withTrailing(path, slash);
}

/** The home of a language: '/' or '/<prefix>/'. */
export function homePath(prefix: string): string {
  return prefix === '' ? '/' : `${prefix}/`;
}

/** The search results URL for a query. */
export function searchPath(prefix: string, terms: string): string {
  return `${homePath(prefix)}?s=${encodeURIComponent(terms)}`;
}

/** decodeURIComponent that gives null for malformed escapes. */
export function decodePath(path: string): string | null {
  try {
    return decodeURIComponent(path);
  } catch (_e) {
    return null;
  }
}
