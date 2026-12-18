// The media library (PLAN 5.1, 7.3, 13.6): `media` rows, the `Media` and `MediaInfo` shapes built from them, the
// list query, updates and the move to the trash. Files live under `uploads/`; a trashed row points into
// `uploads/.trash/` (the `file`, `sizes` and `variants` paths start with `.trash/`), which is never served.
import { mkdir, rename } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { Database } from 'better-sqlite3';
import type { Media, MediaKind, MediaQuery } from '@folio/shared/hooks';
import type { MediaInfo } from '@folio/shared/render';
import { within } from '../security/paths.js';
import { mediaSettings } from './settings.js';
import { mediaUsage } from './usage.js';

/** A `media` row (5.1). */
export interface MediaRow {
  id: number;
  author_id: number | null;
  attached_post_id: number | null;
  file: string;
  original_name: string;
  mime: string;
  kind: MediaKind;
  width: number | null;
  height: number | null;
  duration_ms: number | null;
  filesize: number;
  sha256: string;
  sizes: string;
  variants: string;
  title: string;
  alt: string;
  caption: string;
  description: string;
  meta: string;
  focal_x: number;
  focal_y: number;
  original_file: string | null;
  edited_at: number | null;
  created_at: number;
  updated_at: number;
}

/** One generated size as `media.sizes` stores it. */
export interface StoredSize {
  file: string;
  width: number;
  height: number;
  filesize: number;
}

export type StoredSizes = Record<string, StoredSize>;
export type StoredVariants = Record<string, Record<string, { file: string; filesize: number }>>;

export const MEDIA_KINDS: readonly MediaKind[] = ['image', 'video', 'audio', 'document', 'other'];

/** The folder under `uploads/` that holds trashed files. */
export const TRASH_PREFIX = '.trash/';

export function isTrashed(row: Pick<MediaRow, 'file'>): boolean {
  return row.file.startsWith(TRASH_PREFIX);
}

/** The public URL of a file under `uploads/` (root-relative, each segment encoded). */
export function uploadsUrl(file: string): string {
  return `/uploads/${file.split('/').map(encodeURIComponent).join('/')}`;
}

function parseObject(json: string): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(json);
    return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  } catch (_e) {
    return {};
  }
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

const posInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v > 0;

/** `media.sizes` of a row; entries that are not well formed are left out. */
export function parseSizes(json: string): StoredSizes {
  const out: StoredSizes = {};
  for (const [name, v] of Object.entries(parseObject(json))) {
    if (!isRecord(v)) continue;
    const { file, width, height, filesize } = v;
    if (typeof file === 'string' && file !== '' && posInt(width) && posInt(height)) {
      out[name] = { file, width, height, filesize: typeof filesize === 'number' && filesize >= 0 ? filesize : 0 };
    }
  }
  return out;
}

/** `media.variants` of a row (plugins, 5.1); entries that are not well formed are left out. */
export function parseVariants(json: string): StoredVariants {
  const out: StoredVariants = {};
  for (const [size, byMime] of Object.entries(parseObject(json))) {
    if (!isRecord(byMime)) continue;
    const entry: Record<string, { file: string; filesize: number }> = {};
    for (const [mime, v] of Object.entries(byMime)) {
      if (!isRecord(v) || typeof v['file'] !== 'string' || v['file'] === '') continue;
      const filesize = v['filesize'];
      entry[mime] = { file: v['file'], filesize: typeof filesize === 'number' && filesize >= 0 ? filesize : 0 };
    }
    if (Object.keys(entry).length > 0) out[size] = entry;
  }
  return out;
}

/** The REST shape of 7.3. */
export function toMedia(row: MediaRow, usage?: Media['usage']): Media {
  const sizes: Media['sizes'] = {};
  for (const [name, s] of Object.entries(parseSizes(row.sizes))) {
    sizes[name] = { url: uploadsUrl(s.file), width: s.width, height: s.height };
  }
  return {
    id: row.id,
    kind: row.kind,
    mime: row.mime,
    url: uploadsUrl(row.file),
    originalName: row.original_name,
    width: row.width,
    height: row.height,
    filesize: row.filesize,
    sizes,
    title: row.title,
    alt: row.alt,
    caption: row.caption,
    description: row.description,
    focal: { x: row.focal_x, y: row.focal_y },
    edited: row.original_file !== null,
    authorId: row.author_id,
    attachedPostId: row.attached_post_id,
    ...(usage ? { usage } : {}),
    createdAt: row.created_at,
  };
}

/** What RenderContext.media() returns (4.7). */
export function toMediaInfo(row: MediaRow): MediaInfo {
  return {
    id: row.id,
    url: uploadsUrl(row.file),
    mime: row.mime,
    width: row.width,
    height: row.height,
    alt: row.alt,
    focal: { x: row.focal_x, y: row.focal_y },
    sizes: parseSizes(row.sizes),
    variants: parseVariants(row.variants),
  };
}

/** A row, trashed or not. */
export function getMediaRow(db: Database, id: number): MediaRow | undefined {
  if (!Number.isSafeInteger(id) || id <= 0) return undefined;
  return db.prepare('SELECT * FROM media WHERE id = ?').get(id) as MediaRow | undefined;
}

/** A row that is not in the trash. */
export function liveMediaRow(db: Database, id: number): MediaRow | undefined {
  const row = getMediaRow(db, id);
  return row && !isTrashed(row) ? row : undefined;
}

/** `Media` with `usage`, or undefined when the id is unknown or trashed. */
export function getMedia(db: Database, id: number): Media | undefined {
  const row = liveMediaRow(db, id);
  return row ? toMedia(row, mediaUsage(db, row.id)) : undefined;
}

/**
 * The library query: MediaQuery (7.3) plus the filters of `GET /api/v1/media` (7.4). `attachedPostId: 0` means
 * "Unattached"; `month` is `YYYY-MM` of the upload time in UTC; `ids` picks rows by id.
 */
export interface MediaListQuery extends MediaQuery {
  month?: string;
  ids?: number[];
}

function escapeLike(s: string): string {
  return s.replace(/[\\%_]/g, (c) => `\\${c}`);
}

/** Rows that are not in the trash, newest first unless `order` is `asc`. `limit` 1-200, default 50. */
export function listMedia(db: Database, q: MediaListQuery = {}): { items: Media[]; total: number } {
  const where: string[] = [`file NOT LIKE '.trash/%'`];
  const params: Array<string | number> = [];
  const kinds = q.kind === undefined ? [] : Array.isArray(q.kind) ? q.kind : [q.kind];
  if (kinds.length > 0) {
    where.push(`kind IN (${kinds.map(() => '?').join(', ')})`);
    params.push(...kinds);
  }
  if (q.mime && q.mime.length > 0) {
    where.push(`mime IN (${q.mime.map(() => '?').join(', ')})`);
    params.push(...q.mime);
  }
  const search = q.search?.trim() ?? '';
  if (search !== '') {
    const like = `%${escapeLike(search)}%`;
    where.push(`(title LIKE ? ESCAPE '\\' OR original_name LIKE ? ESCAPE '\\' OR alt LIKE ? ESCAPE '\\' OR caption LIKE ? ESCAPE '\\')`);
    params.push(like, like, like, like);
  }
  if (q.attachedPostId !== undefined) {
    if (q.attachedPostId === 0) where.push('attached_post_id IS NULL');
    else {
      where.push('attached_post_id = ?');
      params.push(q.attachedPostId);
    }
  }
  if (q.month !== undefined) {
    where.push(`strftime('%Y-%m', created_at / 1000, 'unixepoch') = ?`);
    params.push(q.month);
  }
  if (q.ids !== undefined) {
    if (q.ids.length === 0) return { items: [], total: 0 };
    where.push(`id IN (${q.ids.map(() => '?').join(', ')})`);
    params.push(...q.ids);
  }
  const order = q.order === 'asc' ? 'ASC' : 'DESC';
  if (q.afterId !== undefined) {
    where.push(order === 'ASC' ? 'id > ?' : 'id < ?');
    params.push(q.afterId);
  }
  const limit = Math.min(200, Math.max(1, Math.trunc(q.limit ?? 50)));
  const offset = Math.max(0, Math.trunc(q.offset ?? 0));
  const clause = where.join(' AND ');
  const total = (db.prepare(`SELECT COUNT(*) AS n FROM media WHERE ${clause}`).get(...params) as { n: number }).n;
  const rows = db
    .prepare(`SELECT * FROM media WHERE ${clause} ORDER BY id ${order} LIMIT ? OFFSET ?`)
    .all(...params, limit, offset) as MediaRow[];
  return { items: rows.map((row) => toMedia(row)), total };
}

/** The fields `PATCH /api/v1/media/:id` changes in P1. */
export interface MediaPatch {
  title?: string;
  alt?: string;
  caption?: string;
  description?: string;
  attachedPostId?: number | null;
}

export function updateMediaRow(db: Database, id: number, patch: MediaPatch, now = Date.now()): MediaRow | undefined {
  const sets: string[] = [];
  const params: Array<string | number | null> = [];
  const columns = { title: 'title', alt: 'alt', caption: 'caption', description: 'description', attachedPostId: 'attached_post_id' } as const;
  for (const [key, column] of Object.entries(columns) as Array<[keyof MediaPatch, string]>) {
    const value = patch[key];
    if (value === undefined) continue;
    sets.push(`${column} = ?`);
    params.push(value);
  }
  sets.push('updated_at = ?');
  params.push(now);
  db.prepare(`UPDATE media SET ${sets.join(', ')} WHERE id = ?`).run(...params, id);
  return getMediaRow(db, id);
}

/** Every file of a row relative to `uploads/`: the original, the untouched original of an edit, sizes, variants. */
export function rowFiles(row: MediaRow): string[] {
  const files = new Set<string>([row.file]);
  if (row.original_file) files.add(row.original_file);
  for (const s of Object.values(parseSizes(row.sizes))) files.add(s.file);
  for (const byMime of Object.values(parseVariants(row.variants))) for (const v of Object.values(byMime)) files.add(v.file);
  return [...files];
}

function prefixPaths(row: MediaRow, change: (file: string) => string): Pick<MediaRow, 'file' | 'original_file' | 'sizes' | 'variants'> {
  const sizes = parseSizes(row.sizes);
  for (const s of Object.values(sizes)) s.file = change(s.file);
  const variants = parseVariants(row.variants);
  for (const byMime of Object.values(variants)) for (const v of Object.values(byMime)) v.file = change(v.file);
  return {
    file: change(row.file),
    original_file: row.original_file === null ? null : change(row.original_file),
    sizes: JSON.stringify(sizes),
    variants: JSON.stringify(variants),
  };
}

/**
 * Moves a row's files to `uploads/.trash/` (13.6) and points the row there. `updated_at` becomes the time it was
 * trashed, which the trash purge reads. A file that is already missing is skipped; if a move fails, the files
 * moved so far go back and the error is thrown.
 */
export async function trashMediaRow(db: Database, row: MediaRow, now = Date.now()): Promise<MediaRow> {
  if (isTrashed(row)) return row;
  const { uploadsDir } = mediaSettings();
  const moved: Array<[string, string]> = [];
  const next = prefixPaths(row, (file) => TRASH_PREFIX + file);
  try {
    for (const file of rowFiles(row)) {
      const from = within(uploadsDir, file);
      const to = within(uploadsDir, TRASH_PREFIX + file);
      await mkdir(dirname(to), { recursive: true });
      try {
        await rename(from, to);
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === 'ENOENT') continue;
        throw err;
      }
      moved.push([from, to]);
    }
    db.prepare('UPDATE media SET file = ?, original_file = ?, sizes = ?, variants = ?, updated_at = ? WHERE id = ?').run(
      next.file,
      next.original_file,
      next.sizes,
      next.variants,
      now,
      row.id,
    );
  } catch (err) {
    for (const [from, to] of moved.reverse()) await rename(to, from).catch(() => undefined);
    throw err;
  }
  return { ...row, ...next, updated_at: now };
}
