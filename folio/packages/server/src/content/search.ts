// Full-text search over posts (PLAN 13.8): FTS5 over title (weight 5), excerpt (2) and content_text (1) with bm25,
// filtered by language, status and type. A visitor's query never reaches FTS as syntax: it is cut to 100
// characters and split into quoted terms, with a prefix match on the last one. Snippets are escaped before the
// match markers become <mark>.
import type { Database } from 'better-sqlite3';
import { escapeHtml } from '@folio/shared/render';
import type { PostStatus } from '@folio/shared/schema';
import type { PostRow } from './rows.js';

export const SEARCH_MAX_CHARS = 100;
const MAX_TERMS = 12;
/** Sentinels around matches in snippet(). Text never shows them: unpaired ones are dropped after escaping. */
const OPEN = '\u0002';
const CLOSE = '\u0003';

/** The FTS5 MATCH expression for a typed query, or null when nothing searchable is left. */
export function ftsQuery(input: string): string | null {
  const words = input
    .slice(0, SEARCH_MAX_CHARS)
    .normalize('NFC')
    .split(/[^\p{L}\p{N}_]+/u)
    .filter((w) => w !== '')
    .slice(0, MAX_TERMS);
  if (words.length === 0) return null;
  return words.map((w, i) => `"${w.replace(/"/g, '""')}"${i === words.length - 1 ? '*' : ''}`).join(' ');
}

/** Escapes a snippet() result, then turns the sentinel pairs into <mark>; stray sentinels are dropped. */
export function highlightSnippet(raw: string): string {
  const escaped = escapeHtml(raw);
  const open = new RegExp(`${OPEN}([^${OPEN}${CLOSE}]*)${CLOSE}`, 'g');
  return escaped.replace(open, '<mark>$1</mark>').replace(new RegExp(`[${OPEN}${CLOSE}]`, 'g'), '');
}

export interface SearchOptions {
  q: string;
  lang: string;
  types: readonly string[];
  statuses?: readonly PostStatus[];
  /** Password-protected posts are left out unless this is true. */
  includeProtected?: boolean;
  limit?: number;
  offset?: number;
}

export interface SearchHit {
  row: PostRow;
  /** HTML: escaped text with <mark> around the matches. */
  snippet: string;
  rank: number;
}

/** Posts matching a query, best first, and how many match in all. */
export function searchPosts(db: Database, opts: SearchOptions): { hits: SearchHit[]; total: number } {
  const match = ftsQuery(opts.q);
  const types = [...new Set(opts.types)];
  const statuses = [...new Set(opts.statuses ?? ['published'])];
  if (match === null || types.length === 0 || statuses.length === 0) return { hits: [], total: 0 };
  const where = [
    'posts_fts MATCH ?',
    'p.lang = ?',
    `p.type IN (${types.map(() => '?').join(', ')})`,
    `p.status IN (${statuses.map(() => '?').join(', ')})`,
    ...(opts.includeProtected ? [] : ['p.password_hash IS NULL']),
  ].join(' AND ');
  const params = [match, opts.lang, ...types, ...statuses];
  const limit = Math.min(Math.max(opts.limit ?? 20, 1), 100);
  const offset = Math.max(opts.offset ?? 0, 0);
  try {
    const total = (db.prepare(`SELECT COUNT(*) AS n FROM posts_fts JOIN posts p ON p.id = posts_fts.rowid WHERE ${where}`).get(...params) as {
      n: number;
    }).n;
    const rows = db
      .prepare(
        `SELECT p.*, bm25(posts_fts, 5.0, 2.0, 1.0, 0.0) AS rank,
                snippet(posts_fts, -1, '${OPEN}', '${CLOSE}', '...', 24) AS snip
           FROM posts_fts JOIN posts p ON p.id = posts_fts.rowid
          WHERE ${where}
          ORDER BY rank, p.published_at DESC, p.id DESC
          LIMIT ? OFFSET ?`,
      )
      .all(...params, limit, offset) as Array<PostRow & { rank: number; snip: string }>;
    return {
      total,
      hits: rows.map(({ rank, snip, ...row }) => ({ row: row as PostRow, rank, snippet: highlightSnippet(snip) })),
    };
  } catch (_e) {
    // A query FTS5 still refuses finds nothing rather than failing the page.
    return { hits: [], total: 0 };
  }
}
