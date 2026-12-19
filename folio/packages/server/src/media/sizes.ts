// Image processing with sharp (PLAN 13.6 steps 3 and 4, D19, 14.7): the original is re-encoded in its own format
// with EXIF orientation applied and every bit of metadata dropped, scaled down to `media_max_px`, and the sizes
// of `media.image_sizes` are cut from it. sharp runs one thread with no cache, since a Pi has little memory.
import type { Database } from 'better-sqlite3';
import sharp, { type Metadata, type Sharp } from 'sharp';
import type { EncodeOptions, ImageSizeDef, User } from '@folio/shared/hooks';
import { getOption } from '../db/options.js';
import { HttpError } from '../runtime/errors.js';
import { applyFilters } from '../runtime/hooks.js';

sharp.concurrency(1);
sharp.cache(false);

/** The formats sharp reads and writes for uploads; other image types (a plugin's SVG) skip sharp. */
export type SharpFormat = 'jpeg' | 'png' | 'gif' | 'webp' | 'avif';

export const SHARP_FORMATS: Readonly<Record<string, SharpFormat>> = {
  'image/jpeg': 'jpeg',
  'image/png': 'png',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/avif': 'avif',
};

/** D19: thumbnail 300 x 300 cropped, medium 768, large 1280 and xlarge 1920 wide. */
export const CORE_IMAGE_SIZES: readonly ImageSizeDef[] = [
  { name: 'thumbnail', width: 300, height: 300, crop: true },
  { name: 'medium', width: 768, crop: false },
  { name: 'large', width: 1280, crop: false },
  { name: 'xlarge', width: 1920, crop: false },
];

const SIZE_NAME_RE = /^[a-z0-9][a-z0-9_-]{0,39}$/;
const MAX_SIZE_PX = 10_000;

function intIn(value: unknown, min: number, max: number, fallback: number): number {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max ? value : fallback;
}

/** The sizes to generate: core's, then what `media.image_sizes` adds. Bad entries and repeated names are dropped. */
export async function imageSizeDefs(): Promise<ImageSizeDef[]> {
  const list = await applyFilters(
    'media.image_sizes',
    CORE_IMAGE_SIZES.map((s) => ({ ...s })),
    {},
  );
  const out: ImageSizeDef[] = [];
  const seen = new Set<string>(['full']);
  for (const def of Array.isArray(list) ? list : []) {
    if (typeof def !== 'object' || def === null || typeof def.name !== 'string' || !SIZE_NAME_RE.test(def.name)) continue;
    if (seen.has(def.name)) continue;
    const width = intIn(def.width, 1, MAX_SIZE_PX, 0);
    if (width === 0) continue;
    const height = def.height === undefined ? undefined : intIn(def.height, 1, MAX_SIZE_PX, 0);
    if (height === 0) continue;
    seen.add(def.name);
    out.push({ name: def.name, width, ...(height === undefined ? {} : { height }), crop: def.crop === true });
  }
  return out;
}

/** Core's encode options (9.7): `media_max_px` and `media_jpeg_quality` (5.4). */
export function defaultEncodeOptions(db: Database): EncodeOptions {
  const maxPx = intIn(getOption<unknown>(db, 'media_max_px', 2560), 64, MAX_SIZE_PX * 2, 2560);
  const quality = intIn(getOption<unknown>(db, 'media_jpeg_quality', 82), 1, 100, 82);
  return {
    maxPx,
    jpeg: { quality, mozjpeg: false, progressive: true },
    png: { compressionLevel: 9, palette: false, quality: 90 },
    webp: { quality },
  };
}

/** Core's options through `media.encode_options`; values out of range fall back to core's. */
export async function encodeOptionsFor(db: Database, mime: string, user: User | null): Promise<EncodeOptions> {
  const base = defaultEncodeOptions(db);
  const v = await applyFilters('media.encode_options', structuredClone(base), { mime, user });
  if (typeof v !== 'object' || v === null) return base;
  const jpeg: Partial<EncodeOptions['jpeg']> = v.jpeg ?? {};
  const png: Partial<EncodeOptions['png']> = v.png ?? {};
  const webp: Partial<EncodeOptions['webp']> = v.webp ?? {};
  return {
    maxPx: intIn(v.maxPx, 64, MAX_SIZE_PX * 2, base.maxPx),
    jpeg: {
      quality: intIn(jpeg.quality, 1, 100, base.jpeg.quality),
      mozjpeg: typeof jpeg.mozjpeg === 'boolean' ? jpeg.mozjpeg : base.jpeg.mozjpeg,
      progressive: typeof jpeg.progressive === 'boolean' ? jpeg.progressive : base.jpeg.progressive,
    },
    png: {
      compressionLevel: intIn(png.compressionLevel, 0, 9, base.png.compressionLevel),
      palette: typeof png.palette === 'boolean' ? png.palette : base.png.palette,
      quality: intIn(png.quality, 1, 100, base.png.quality),
    },
    webp: { quality: intIn(webp.quality, 1, 100, base.webp.quality) },
  };
}

function encode(img: Sharp, format: SharpFormat, o: EncodeOptions): Sharp {
  switch (format) {
    case 'jpeg':
      return img.jpeg({ quality: o.jpeg.quality, mozjpeg: o.jpeg.mozjpeg, progressive: o.jpeg.progressive });
    case 'png':
      return img.png({ compressionLevel: o.png.compressionLevel, palette: o.png.palette, quality: o.png.quality });
    case 'webp':
      return img.webp({ quality: o.webp.quality });
    case 'gif':
      return img.gif();
    case 'avif':
      return img.avif();
  }
}

/** 415 for an image sharp cannot read (a damaged file, or bytes that only start like an image). */
function unreadable(): HttpError {
  // i18n-keys: media.errors.unreadable_image
  return new HttpError(415, 'unsupported_media_type', undefined, {}, {
    details: [{ path: 'file', key: 'media.errors.unreadable_image' }],
  });
}

function isPixelLimitError(err: unknown): boolean {
  return err instanceof Error && /pixel limit/i.test(err.message);
}

export interface EncodedImage {
  buffer: Buffer;
  width: number;
  height: number;
  /** Animated GIF or WebP: frames kept, no sizes (13.6). */
  animated: boolean;
}

/**
 * Re-encodes an uploaded image (13.6 step 3): header check against `maxPixels` (422 `image_too_large`), EXIF
 * orientation applied, scaled down to `maxPx`, encoded in its own format without metadata. Animated GIF and WebP
 * keep their frames at their own size.
 */
export async function encodeOriginal(
  input: string | Buffer,
  format: SharpFormat,
  opts: EncodeOptions,
  maxPixels: number,
): Promise<EncodedImage> {
  let meta: Metadata;
  try {
    // The header only: sharp decodes nothing here, so no pixel limit is needed to read it.
    meta = await sharp(input, { limitInputPixels: false }).metadata();
  } catch (_e) {
    throw unreadable();
  }
  const width = meta.width ?? 0;
  const height = meta.height ?? 0;
  if (width <= 0 || height <= 0) throw unreadable();
  const pages = meta.pages ?? 1;
  const animated = pages > 1 && (format === 'gif' || format === 'webp');
  if (width * height * (animated ? pages : 1) > maxPixels) {
    // i18n-keys: media.errors.image_too_large
    throw new HttpError(422, 'image_too_large', undefined, {}, {
      details: [
        {
          path: 'file',
          key: 'media.errors.image_too_large',
          vars: { width, height, limit: maxPixels },
        },
      ],
    });
  }
  try {
    let img = sharp(input, { limitInputPixels: maxPixels, animated }).rotate();
    if (!animated) img = img.resize({ width: opts.maxPx, height: opts.maxPx, fit: 'inside', withoutEnlargement: true });
    const { data, info } = await encode(img, format, opts).toBuffer({ resolveWithObject: true });
    return { buffer: data, width: info.width, height: animated ? (info.pageHeight ?? height) : info.height, animated };
  } catch (err) {
    if (isPixelLimitError(err)) throw new HttpError(422, 'image_too_large');
    throw unreadable();
  }
}

/** The width and height of an image buffer that has already passed encodeOriginal (or a plugin's before_store). */
export async function imageDimensions(buffer: Buffer, maxPixels: number): Promise<{ width: number; height: number; pages: number }> {
  try {
    const meta = await sharp(buffer, { limitInputPixels: maxPixels }).metadata();
    if (!meta.width || !meta.height) throw unreadable();
    return { width: meta.width, height: meta.height, pages: meta.pages ?? 1 };
  } catch (err) {
    if (err instanceof HttpError) throw err;
    if (isPixelLimitError(err)) throw new HttpError(422, 'image_too_large');
    throw unreadable();
  }
}

/** The pixel size a size definition gives for an original, or null when the original is not larger (D19). */
export function sizeTarget(def: ImageSizeDef, width: number, height: number): { width: number; height: number } | null {
  if (def.crop) {
    const w = Math.min(def.width, width);
    const h = Math.min(def.height ?? def.width, height);
    return w === width && h === height ? null : { width: w, height: h };
  }
  const scale = Math.min(def.width / width, def.height === undefined ? Infinity : def.height / height);
  if (scale >= 1) return null;
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** One size cut from the re-encoded original, in the same format and with the same encode options. */
export async function renderSize(
  original: Buffer,
  format: SharpFormat,
  target: { width: number; height: number },
  crop: boolean,
  opts: EncodeOptions,
  maxPixels: number,
): Promise<{ buffer: Buffer; width: number; height: number }> {
  const img = sharp(original, { limitInputPixels: maxPixels }).resize({
    width: target.width,
    height: target.height,
    fit: crop ? 'cover' : 'fill',
    position: 'centre',
  });
  const { data, info } = await encode(img, format, opts).toBuffer({ resolveWithObject: true });
  return { buffer: data, width: info.width, height: info.height };
}

function svgLength(value: string | undefined): number | null {
  if (value === undefined) return null;
  const m = /^\s*([0-9]*\.?[0-9]+)\s*(px)?\s*$/i.exec(value);
  if (!m?.[1]) return null;
  const n = Math.round(Number(m[1]));
  return n > 0 && n <= 100_000 ? n : null;
}

/**
 * The size of an SVG (a plugin upload type, 13.6): from the root element's `viewBox`, else its `width` and
 * `height` in pixels; null when neither gives a size.
 */
export function svgSize(buf: Uint8Array): { width: number; height: number } | null {
  const text = new TextDecoder('utf-8').decode(buf.subarray(0, 65_536));
  const root = /<svg\b([^>]*)>/i.exec(text);
  if (!root?.[1]) return null;
  const attrs = new Map<string, string>();
  for (const m of root[1].matchAll(/([a-zA-Z_:][\w:.-]*)\s*=\s*("([^"]*)"|'([^']*)')/g)) {
    if (m[1]) attrs.set(m[1].toLowerCase(), m[3] ?? m[4] ?? '');
  }
  const box = attrs.get('viewbox')?.trim().split(/[\s,]+/).map(Number);
  if (box && box.length === 4 && box.every(Number.isFinite)) {
    const w = Math.round(box[2] ?? 0);
    const h = Math.round(box[3] ?? 0);
    if (w > 0 && h > 0 && w <= 100_000 && h <= 100_000) return { width: w, height: h };
  }
  const w = svgLength(attrs.get('width'));
  const h = svgLength(attrs.get('height'));
  return w !== null && h !== null ? { width: w, height: h } : null;
}
