// Server autosaves (PLAN 12.10, 5.1 `autosaves`): one row per post and user, overwritten on every autosave and
// never a revision, so a published page does not change until Update. A save by that user deletes it.
import type { Database } from 'better-sqlite3';
import type { FolioDoc } from '@folio/shared/schema';
import { parseDoc } from './rows.js';

/** Autosaves older than this are deleted by `core.autosave_cleanup` (13.10). */
export const AUTOSAVE_MAX_AGE_MS = 30 * 24 * 3600_000;

/** What `GET /api/v1/posts/:id?context=edit` returns in `autosave`. */
export interface AutosaveView {
  baseVersion: number;
  title: string;
  excerpt: string;
  doc: FolioDoc;
  meta: Record<string, unknown>;
  updatedAt: number;
}

export function putAutosave(
  db: Database,
  a: { postId: number; userId: number; baseVersion: number; title: string; excerpt: string; doc: FolioDoc; meta: Record<string, unknown>; now: number },
): void {
  db.prepare(
    `INSERT INTO autosaves (post_id, user_id, base_version, title, excerpt, doc, meta, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(post_id, user_id) DO UPDATE SET base_version = excluded.base_version, title = excluded.title,
       excerpt = excluded.excerpt, doc = excluded.doc, meta = excluded.meta, updated_at = excluded.updated_at`,
  ).run(a.postId, a.userId, a.baseVersion, a.title, a.excerpt, JSON.stringify(a.doc), JSON.stringify(a.meta), a.now);
}

export function deleteAutosave(db: Database, postId: number, userId: number): void {
  db.prepare('DELETE FROM autosaves WHERE post_id = ? AND user_id = ?').run(postId, userId);
}

export function getAutosave(db: Database, postId: number, userId: number): AutosaveView | null {
  const row = db.prepare('SELECT * FROM autosaves WHERE post_id = ? AND user_id = ?').get(postId, userId) as
    | { base_version: number; title: string; excerpt: string; doc: string; meta: string; updated_at: number }
    | undefined;
  if (!row) return null;
  let meta: Record<string, unknown> = {};
  try {
    const parsed: unknown = JSON.parse(row.meta);
    if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) meta = parsed as Record<string, unknown>;
  } catch (_e) {
    meta = {};
  }
  return { baseVersion: row.base_version, title: row.title, excerpt: row.excerpt, doc: parseDoc(row.doc), meta, updatedAt: row.updated_at };
}

/** Deletes autosaves older than 30 days; returns how many. */
export function purgeAutosaves(db: Database, now: number): number {
  return db.prepare('DELETE FROM autosaves WHERE updated_at < ?').run(now - AUTOSAVE_MAX_AGE_MS).changes;
}
