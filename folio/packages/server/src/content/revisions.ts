// Revisions (PLAN 5.1, 12.11): a copy of the title, excerpt, document and meta after each save that changed them,
// kept up to `revisions_keep` per post (-1 keeps all). Restoring one is a save with `saveReason: 'restore'`.
import type { Database } from 'better-sqlite3';
import type { FolioDoc } from '@folio/shared/schema';
import { walk } from '@folio/shared/schema';
import { getOption } from '../db/options.js';
import { parseDoc } from './rows.js';

export type RevisionReason = 'save' | 'publish' | 'restore' | 'import';
export const REVISION_REASONS: readonly RevisionReason[] = ['save', 'publish', 'restore', 'import'];

export interface RevisionRow {
  id: number;
  post_id: number;
  author_id: number | null;
  reason: RevisionReason;
  title: string;
  excerpt: string;
  doc: string;
  meta: string;
  content_hash: string;
  created_at: number;
}

/** What `GET /api/v1/revisions/:id` returns (7.4). */
export interface RevisionView {
  id: number;
  postId: number;
  title: string;
  excerpt: string;
  doc: FolioDoc;
  meta: Record<string, unknown>;
  createdAt: number;
}

export interface RevisionStats {
  added: number;
  removed: number;
  changed: number;
  moved: number;
}

/** A row of `GET /api/v1/posts/:id/revisions` (7.4). */
export interface RevisionListItem {
  id: number;
  reason: RevisionReason;
  authorName: string;
  createdAt: number;
  stats: RevisionStats;
}

export function addRevision(
  db: Database,
  r: { postId: number; authorId: number | null; reason: RevisionReason; title: string; excerpt: string; doc: string; meta: string; contentHash: string; now: number },
): number {
  const result = db
    .prepare(
      `INSERT INTO revisions (post_id, author_id, reason, title, excerpt, doc, meta, content_hash, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(r.postId, r.authorId, r.reason, r.title, r.excerpt, r.doc, r.meta, r.contentHash, r.now);
  return Number(result.lastInsertRowid);
}

/** Deletes the oldest revisions past `revisions_keep` (5.4); -1 keeps every one. */
export function pruneRevisions(db: Database, postId: number): void {
  const keep = getOption<number>(db, 'revisions_keep', 50);
  if (typeof keep !== 'number' || keep < 0) return;
  db.prepare(
    `DELETE FROM revisions WHERE post_id = ? AND id NOT IN
       (SELECT id FROM revisions WHERE post_id = ? ORDER BY id DESC LIMIT ?)`,
  ).run(postId, postId, keep);
}

export function latestRevisionId(db: Database, postId: number): number | null {
  const row = db.prepare('SELECT id FROM revisions WHERE post_id = ? ORDER BY id DESC LIMIT 1').get(postId) as { id: number } | undefined;
  return row?.id ?? null;
}

export function getRevisionRow(db: Database, id: number): RevisionRow | undefined {
  return db.prepare('SELECT * FROM revisions WHERE id = ?').get(id) as RevisionRow | undefined;
}

function parseMeta(json: string): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(json);
    return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  } catch (_e) {
    return {};
  }
}

export function toRevisionView(row: RevisionRow): RevisionView {
  return {
    id: row.id,
    postId: row.post_id,
    title: row.title,
    excerpt: row.excerpt,
    doc: parseDoc(row.doc),
    meta: parseMeta(row.meta),
    createdAt: row.created_at,
  };
}

interface Place {
  parent: string;
  index: number;
  body: string;
}

function places(doc: FolioDoc): Map<string, Place> {
  const out = new Map<string, Place>();
  walk(doc, (b, info) => {
    out.set(b.id, { parent: info.parent?.id ?? 'root', index: info.index, body: JSON.stringify([b.type, b.v ?? 1, b.attrs]) });
  });
  return out;
}

/** Positions in `seq` that are not part of its longest increasing run: the blocks that moved among their siblings. */
function outOfOrder(seq: readonly number[]): number {
  const tails: number[] = [];
  for (const x of seq) {
    let lo = 0;
    let hi = tails.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if ((tails[mid] ?? 0) < x) lo = mid + 1;
      else hi = mid;
    }
    tails[lo] = x;
  }
  return seq.length - tails.length;
}

/**
 * How one document differs from the one before it, by block id: added, removed, changed (attributes or type) and
 * moved (another parent, or another order among the siblings both versions share).
 */
export function blockStats(before: FolioDoc, after: FolioDoc): RevisionStats {
  const a = places(before);
  const b = places(after);
  const stats: RevisionStats = { added: 0, removed: 0, changed: 0, moved: 0 };
  for (const id of a.keys()) if (!b.has(id)) stats.removed++;
  const byParent = new Map<string, Array<{ id: string; oldIndex: number; newIndex: number }>>();
  for (const [id, p] of b) {
    const old = a.get(id);
    if (old === undefined) {
      stats.added++;
      continue;
    }
    if (old.body !== p.body) stats.changed++;
    if (old.parent !== p.parent) {
      stats.moved++;
      continue;
    }
    const list = byParent.get(p.parent) ?? [];
    list.push({ id, oldIndex: old.index, newIndex: p.index });
    byParent.set(p.parent, list);
  }
  for (const list of byParent.values()) {
    list.sort((x, y) => x.newIndex - y.newIndex);
    stats.moved += outOfOrder(list.map((x) => x.oldIndex));
  }
  return stats;
}

/** Every revision of a post, newest first, each with its changes against the revision before it. */
export function listRevisions(db: Database, postId: number): RevisionListItem[] {
  const rows = db
    .prepare(
      `SELECT r.id, r.reason, r.doc, r.created_at, u.display_name FROM revisions r
         LEFT JOIN users u ON u.id = r.author_id WHERE r.post_id = ? ORDER BY r.id ASC`,
    )
    .all(postId) as Array<{ id: number; reason: RevisionReason; doc: string; created_at: number; display_name: string | null }>;
  const out: RevisionListItem[] = [];
  let previous: FolioDoc = { v: 1, blocks: [] };
  for (const row of rows) {
    const doc = parseDoc(row.doc);
    out.push({ id: row.id, reason: row.reason, authorName: row.display_name ?? '', createdAt: row.created_at, stats: blockStats(previous, doc) });
    previous = doc;
  }
  return out.reverse();
}
