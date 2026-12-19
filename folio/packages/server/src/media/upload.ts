// The upload pipeline (PLAN 13.6, 14.7). importFile takes a file already on disk through the same checks and
// re-encoding as an upload: starter art, the demo seed and api.media.importFile use it (3.5).
//
// Steps: free space (507), size limit (413), type from the first bytes agreeing with the extension (415; SVG,
// HTML, scripts and executables refused unless a plugin upload type takes the file with its own sniff), images
// re-encoded by sharp (EXIF orientation applied, metadata dropped, 422 past the pixel limit), `media.before_store`,
// a random-suffix file name under `uploads/YYYY/MM/`, the sizes of `media.image_sizes`, then the `media` row.
import { createHash, randomInt } from 'node:crypto';
import { createReadStream, existsSync } from 'node:fs';
import { copyFile, mkdir, open, readFile, rename, rm, stat, statfs, writeFile } from 'node:fs/promises';
import { basename, dirname, extname, join } from 'node:path';
import type { Media, MediaKind, StoredFile, UploadType, User } from '@folio/shared/hooks';
import { slugify } from '@folio/shared/lang';
import { getOption } from '../db/options.js';
import { runtimeDb } from '../runtime/context.js';
import { HttpError, isHttpErrorLike, isValidationErrorLike } from '../runtime/errors.js';
import { applyFilters, doAction, hasHook } from '../runtime/hooks.js';
import { sniff, sniffWithExtension } from '../security/sniff.js';
import { within } from '../security/paths.js';
import { MEDIA_KINDS, TRASH_PREFIX, toMedia, type MediaRow, type StoredSize, type StoredSizes } from './library.js';
import { mediaSettings, type MediaSettings } from './settings.js';
import {
  SHARP_FORMATS,
  encodeOptionsFor,
  encodeOriginal,
  imageDimensions,
  imageSizeDefs,
  renderSize,
  sizeTarget,
  svgSize,
  type SharpFormat,
} from './sizes.js';
import { REFUSED_PLUGIN_EXTENSIONS, refusedPluginMime } from './types.js';

export interface ImportFileMeta {
  title?: string;
  alt?: string;
  originalName: string;
}

export interface StoreFileInput {
  /** The file on disk. */
  path: string;
  /** The name the file had on the uploader's computer; kept for display, and its extension must fit the bytes. */
  originalName: string;
  title?: string;
  alt?: string;
  /** `attached_post_id`; the caller has checked that the post exists and the user may edit it. */
  attachTo?: number | null;
  /** True for a temporary upload that may be moved into place; false copies the file and leaves it. */
  move: boolean;
}

export interface StoreFileResult {
  media: Media;
  /** The earliest media item with the same sha256, when there is one (13.6 step 6). */
  duplicateOf: number | null;
}

const MB = 1024 * 1024;
/** How much of a file the type check reads. */
const HEAD_BYTES = 65_536;
const NAME_ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789';
const SLUG_MAX = 60;

/** A file type the upload accepted: a core type from the sniff table or a plugin's upload type. */
interface AcceptedType {
  mime: string;
  ext: string;
  kind: MediaKind;
  plugin: UploadType | null;
}

function fileError(status: number, code: string, key: string, vars: Record<string, string | number> = {}): HttpError {
  return new HttpError(status, code, undefined, {}, { details: [{ path: 'file', key, vars }] });
}

/** 413 with the limit in MB. */
export function fileTooLarge(maxMb: number): HttpError {
  // i18n-keys: server.validation.file_too_large
  return fileError(413, 'payload_too_large', 'server.validation.file_too_large', { maximum: maxMb });
}

/** 507 when the data volume has less than FOLIO_MIN_FREE_MB free (13.6 step 1). */
export async function checkFreeSpace(settings: MediaSettings = mediaSettings()): Promise<void> {
  if (settings.minFreeMb <= 0) return;
  let free: number;
  try {
    const s = await statfs(settings.dataDir);
    free = s.bavail * s.bsize;
  } catch (_e) {
    return;
  }
  if (free < settings.minFreeMb * MB) throw new HttpError(507, 'insufficient_storage');
}

/** The display name: the last path segment, control characters removed, at most 255 characters. */
export function cleanOriginalName(name: string): string {
  const last = name.split(/[\\/]/).pop() ?? '';
  const cleaned = last.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 255);
  return cleaned === '' ? 'file' : cleaned;
}

function extensionOf(name: string): string {
  return extname(name).slice(1).toLowerCase();
}

function stem(name: string): string {
  const ext = extname(name);
  return ext === '' ? name : name.slice(0, -ext.length);
}

/** D20: the ASCII slug of the original name, at most 60 characters, `file` when nothing is left. */
export function fileSlug(name: string): string {
  return slugify(stem(name)).slice(0, SLUG_MAX).replace(/-+$/, '') || 'file';
}

export function randomSuffix(length = 6): string {
  let s = '';
  for (let i = 0; i < length; i++) s += NAME_ALPHABET[randomInt(NAME_ALPHABET.length)];
  return s;
}

async function readHead(path: string): Promise<Buffer> {
  const fh = await open(path, 'r');
  try {
    const buf = Buffer.alloc(HEAD_BYTES);
    const { bytesRead } = await fh.read(buf, 0, HEAD_BYTES, 0);
    return buf.subarray(0, bytesRead);
  } finally {
    await fh.close();
  }
}

async function hashFile(path: string): Promise<string> {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) hash.update(chunk as Buffer);
  return hash.digest('hex');
}

function looksLikeSvg(head: Uint8Array): boolean {
  const text = new TextDecoder('utf-8').decode(head.subarray(0, 4096));
  return /<svg[\s>/]/i.test(text);
}

/** The upload types plugins add (`media.upload_types`), minus any that would loosen core's checks. */
async function pluginUploadTypes(user: User | null): Promise<UploadType[]> {
  if (!user || !hasHook('media.upload_types')) return [];
  const list = await applyFilters('media.upload_types', [], { user });
  if (!Array.isArray(list)) return [];
  return list.filter(
    (t): t is UploadType =>
      typeof t === 'object' &&
      t !== null &&
      typeof t.ext === 'string' &&
      /^[a-z0-9]{1,10}$/.test(t.ext) &&
      !REFUSED_PLUGIN_EXTENSIONS.has(t.ext) &&
      typeof t.mime === 'string' &&
      /^[a-z]+\/[a-z0-9.+-]+$/i.test(t.mime) &&
      !refusedPluginMime(t.mime) &&
      (MEDIA_KINDS as readonly string[]).includes(t.kind) &&
      typeof t.sniff === 'function',
  );
}

/** The 415 of a refused file, with the reason as a detail in the `media` area. */
function refusal(head: Uint8Array, ext: string): HttpError {
  // i18n-keys: media.errors.svg_refused media.errors.type_mismatch media.errors.type_not_allowed
  if (ext === 'svg' || ext === 'svgz' || looksLikeSvg(head)) {
    return fileError(415, 'unsupported_media_type', 'media.errors.svg_refused');
  }
  if (ext !== '' && sniff(head) !== null) return fileError(415, 'unsupported_media_type', 'media.errors.type_mismatch', { ext });
  return fileError(415, 'unsupported_media_type', 'media.errors.type_not_allowed');
}

/** Core types first (sniffed type and extension must agree), then plugin types with their own sniff (13.6 step 2). */
function acceptType(head: Uint8Array, ext: string, pluginTypes: readonly UploadType[]): AcceptedType {
  const core = sniffWithExtension(head, ext);
  // An Ogg video named .ogg is stored as .ogv, so /uploads serves it as video/ogg like its media row says.
  if (core) return { mime: core.mime, ext: core.mime === 'video/ogg' ? 'ogv' : ext, kind: core.kind, plugin: null };
  for (const t of pluginTypes) {
    if (t.ext !== ext) continue;
    let ok = false;
    try {
      ok = t.sniff(head) === true;
    } catch (_e) {
      ok = false;
    }
    if (ok) return { mime: t.mime.toLowerCase(), ext, kind: t.kind, plugin: t };
  }
  throw refusal(head, ext);
}

function isStoredFile(v: unknown): v is StoredFile {
  if (typeof v !== 'object' || v === null) return false;
  const f = v as Record<string, unknown>;
  return (
    f['buffer'] instanceof Uint8Array &&
    typeof f['mime'] === 'string' &&
    typeof f['ext'] === 'string' &&
    /^[a-z0-9]{1,10}$/i.test(f['ext']) &&
    typeof f['name'] === 'string'
  );
}

/**
 * `media.before_store` (9.7): an HttpError or ValidationError from a callback rejects the upload. For a plugin
 * upload type every error and timeout rejects it with 415, so a file a plugin exists to clean is never stored as
 * it came.
 */
async function beforeStore(value: StoredFile, user: User, pluginType: boolean): Promise<StoredFile> {
  let result: StoredFile;
  try {
    result = await applyFilters('media.before_store', value, { user }, { strict: pluginType });
  } catch (err) {
    if (isHttpErrorLike(err) || isValidationErrorLike(err)) throw err;
    throw fileError(415, 'unsupported_media_type', 'media.errors.type_not_allowed');
  }
  if (isStoredFile(result)) return result;
  if (pluginType) throw fileError(415, 'unsupported_media_type', 'media.errors.type_not_allowed');
  mediaSettings().log.warn('media.before_store returned a value that is not a file; the upload was kept as it was');
  return value;
}

function datedFolder(now: number, yearMonth: boolean): string {
  if (!yearMonth) return '';
  const d = new Date(now);
  return `${d.getUTCFullYear()}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/`;
}

/** A free `uploads/` path for a new original (D20), unused on disk, in the trash and in `media.file`. */
function newFileRel(settings: MediaSettings, slug: string, ext: string, now: number): string {
  const db = runtimeDb();
  const folder = datedFolder(now, getOption<unknown>(db, 'media_year_month_folders', true) !== false);
  const taken = db.prepare('SELECT 1 FROM media WHERE file = ? OR file = ? OR original_file = ?');
  for (let attempt = 0; attempt < 20; attempt++) {
    const rel = `${folder}${slug}-${randomSuffix()}.${ext}`;
    if (taken.get(rel, TRASH_PREFIX + rel, rel)) continue;
    if (existsSync(within(settings.uploadsDir, rel)) || existsSync(within(settings.uploadsDir, TRASH_PREFIX + rel))) continue;
    return rel;
  }
  throw new HttpError(500, 'internal', 'no free upload file name');
}

/** Writes `data` to `uploads/<rel>` through a temporary dot-file and a rename; never replaces a file. */
async function writeUpload(uploadsDir: string, rel: string, data: Uint8Array): Promise<void> {
  const target = within(uploadsDir, rel);
  await mkdir(dirname(target), { recursive: true });
  if (existsSync(target)) throw new HttpError(500, 'internal', `upload file ${rel} exists`);
  const part = join(dirname(target), `.${basename(target)}.${randomSuffix(8)}.part`);
  try {
    await writeFile(part, data, { flag: 'wx' });
    await rename(part, target);
  } catch (err) {
    await rm(part, { force: true });
    throw err;
  }
}

/** Moves (an upload in tmp) or copies (importFile) a file to `uploads/<rel>` without reading it into memory. */
async function placeUpload(uploadsDir: string, rel: string, source: string, move: boolean): Promise<void> {
  const target = within(uploadsDir, rel);
  await mkdir(dirname(target), { recursive: true });
  if (existsSync(target)) throw new HttpError(500, 'internal', `upload file ${rel} exists`);
  const part = join(dirname(target), `.${basename(target)}.${randomSuffix(8)}.part`);
  try {
    let moved = false;
    if (move) {
      try {
        await rename(source, part);
        moved = true;
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== 'EXDEV') throw err;
      }
    }
    if (!moved) await copyFile(source, part);
    await rename(part, target);
  } catch (err) {
    await rm(part, { force: true });
    throw err;
  }
}

async function removeUploads(uploadsDir: string, rels: readonly string[]): Promise<void> {
  for (const rel of rels) await rm(within(uploadsDir, rel), { force: true }).catch(() => undefined);
}

function asBuffer(data: Uint8Array): Buffer {
  return Buffer.isBuffer(data) ? data : Buffer.from(data.buffer, data.byteOffset, data.byteLength);
}

function sharpFormatOf(type: AcceptedType): SharpFormat | undefined {
  return type.plugin ? undefined : SHARP_FORMATS[type.mime];
}

/**
 * Runs a file through the upload pipeline and stores it. Throws HttpError 413, 415, 422 or 507 when the file is
 * refused; nothing is left on disk then.
 */
export async function storeFile(input: StoreFileInput, user: User | null): Promise<StoreFileResult> {
  const settings = mediaSettings();
  const db = runtimeDb();
  await checkFreeSpace(settings);

  const originalName = cleanOriginalName(input.originalName);
  const info = await stat(input.path);
  if (!info.isFile()) throw fileError(415, 'unsupported_media_type', 'media.errors.type_not_allowed');
  if (info.size > settings.uploadMaxMb * MB) throw fileTooLarge(settings.uploadMaxMb);

  const pluginTypes = await pluginUploadTypes(user);
  const head = await readHead(input.path);
  let type = acceptType(head, extensionOf(originalName), pluginTypes);
  const typeMax = type.plugin?.maxMb;
  if (typeof typeMax === 'number' && typeMax > 0 && info.size > typeMax * MB) throw fileTooLarge(typeMax);
  const sha256 = await hashFile(input.path);

  // Images through sharp; everything else keeps its bytes (13.6 steps 3 and 7).
  let buffer: Buffer | null = null;
  let width: number | null = null;
  let height: number | null = null;
  let animated = false;
  const format = sharpFormatOf(type);
  let encodeOpts = format ? await encodeOptionsFor(db, type.mime, user) : null;
  if (format && encodeOpts) {
    const encoded = await encodeOriginal(input.path, format, encodeOpts, settings.imageMaxPixels);
    ({ buffer, width, height, animated } = encoded);
  }

  // media.before_store sees the file as it is about to be stored; a changed file goes through the type check again.
  let storeName = originalName;
  if (user && hasHook('media.before_store')) {
    const data = buffer ?? (await readFile(input.path));
    const result = await beforeStore({ buffer: data, mime: type.mime, ext: type.ext, name: originalName }, user, type.plugin !== null);
    storeName = cleanOriginalName(result.name);
    const changed = result.buffer !== data || result.mime !== type.mime || result.ext.toLowerCase() !== type.ext;
    buffer = asBuffer(result.buffer);
    if (changed) {
      type = acceptType(buffer.subarray(0, HEAD_BYTES), result.ext.toLowerCase(), pluginTypes);
      const newFormat = sharpFormatOf(type);
      width = null;
      height = null;
      animated = false;
      if (newFormat) {
        const dims = await imageDimensions(buffer, settings.imageMaxPixels);
        width = dims.width;
        height = dims.height;
        animated = dims.pages > 1 && (newFormat === 'gif' || newFormat === 'webp');
        if (newFormat !== format || !encodeOpts) encodeOpts = await encodeOptionsFor(db, type.mime, user);
      }
    }
  }
  if (type.mime === 'image/svg+xml') {
    const dims = svgSize(buffer ?? head);
    width = dims?.width ?? null;
    height = dims?.height ?? null;
  }

  const now = Date.now();
  const rel = newFileRel(settings, fileSlug(storeName), type.ext, now);
  const written: string[] = [];
  try {
    if (buffer) await writeUpload(settings.uploadsDir, rel, buffer);
    else await placeUpload(settings.uploadsDir, rel, input.path, input.move);
    written.push(rel);
    const filesize = buffer ? buffer.length : info.size;

    const sizes: StoredSizes = {};
    const finalFormat = sharpFormatOf(type);
    if (finalFormat && encodeOpts && buffer && !animated && width && height) {
      const byDims = new Map<string, StoredSize>();
      for (const def of await imageSizeDefs()) {
        const target = sizeTarget(def, width, height);
        if (!target) continue;
        const key = `${target.width}x${target.height}`;
        const same = byDims.get(key);
        if (same) {
          sizes[def.name] = { ...same };
          continue;
        }
        const out = await renderSize(buffer, finalFormat, target, def.crop, encodeOpts, settings.imageMaxPixels);
        const sizeRel = `${rel.slice(0, -(type.ext.length + 1))}-${out.width}x${out.height}.${type.ext}`;
        await writeUpload(settings.uploadsDir, sizeRel, out.buffer);
        written.push(sizeRel);
        const stored = { file: sizeRel, width: out.width, height: out.height, filesize: out.buffer.length };
        byDims.set(key, stored);
        sizes[def.name] = stored;
      }
    }

    const duplicate = db
      .prepare(`SELECT id FROM media WHERE sha256 = ? AND file NOT LIKE '.trash/%' ORDER BY id LIMIT 1`)
      .get(sha256) as { id: number } | undefined;
    const title = (input.title?.trim() || stem(originalName).trim()).slice(0, 200);
    const result = db
      .prepare(
        `INSERT INTO media (author_id, attached_post_id, file, original_name, mime, kind, width, height, filesize, sha256,
                            sizes, title, alt, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        user?.id ?? null,
        input.attachTo ?? null,
        rel,
        originalName,
        type.mime,
        type.kind,
        width,
        height,
        filesize,
        sha256,
        JSON.stringify(sizes),
        title,
        (input.alt ?? '').trim().slice(0, 500),
        now,
        now,
      );
    const row = db.prepare('SELECT * FROM media WHERE id = ?').get(Number(result.lastInsertRowid)) as MediaRow;
    const media = toMedia(row);
    await doAction('media.uploaded', user ? { media, user } : { media });
    if (Object.keys(sizes).length > 0) await doAction('media.sizes_generated', user ? { media, user } : { media });
    return { media, duplicateOf: duplicate?.id ?? null };
  } catch (err) {
    await removeUploads(settings.uploadsDir, written);
    throw err;
  }
}

/** A file already on disk through the upload checks and re-encoding (3.5); the source file is left in place. */
export async function importFile(path: string, meta: ImportFileMeta, user: User | null): Promise<Media> {
  const input: StoreFileInput = { path, originalName: meta.originalName, move: false };
  if (meta.title !== undefined) input.title = meta.title;
  if (meta.alt !== undefined) input.alt = meta.alt;
  return (await storeFile(input, user)).media;
}
