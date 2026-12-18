// Media for rendering and the `/uploads` files (PLAN 3.5, 4.5, 4.7, 13.6, 14.7). mediaInfo and imageSources are
// what RenderContext.media and RenderContext.imageSources call; serveUploads is step 6 of the request pipeline
// (8.1).
import { extname } from 'node:path';
import express, { type RequestHandler, type Response } from 'express';
import type { ImageSizeName, ImageSources, MediaInfo } from '@folio/shared/render';
import { runtimeDb } from '../runtime/context.js';
import { applyFilters } from '../runtime/hooks.js';
import { uploadHeaders } from '../security/headers.js';
import { liveMediaRow, toMediaInfo, uploadsUrl } from './library.js';
import { SERVED_CONTENT_TYPES } from './types.js';

/** The media item for rendering, or undefined when the id is unknown or in the trash. */
export function mediaInfo(id: number): MediaInfo | undefined {
  const row = liveMediaRow(runtimeDb(), id);
  return row ? toMediaInfo(row) : undefined;
}

interface Candidate {
  url: string;
  width: number;
  height: number;
}

/** True when two pictures have the same aspect ratio, allowing for the rounding of a scaled size. */
function sameRatio(a: Candidate, b: Candidate): boolean {
  return Math.abs(a.width * b.height - b.width * a.height) <= Math.max(a.width, b.width);
}

/**
 * The `<img>` attributes of one size (4.5, 13.6): `src`, `width` and `height` of the size (the original when the
 * size was not generated, since the original is smaller than it, or for `full`), and a `srcset` over the original
 * and every generated size with the same aspect ratio, so a cropped thumbnail never stands in for a wide picture.
 * `sizes` defaults to the size's own width. `sources` stays empty: `media.image_sources` fills it (image-optimizer).
 */
export function imageSources(m: MediaInfo, size: ImageSizeName, sizesAttr?: string): ImageSources {
  const full: Candidate | null = m.width && m.height ? { url: m.url, width: m.width, height: m.height } : null;
  const stored = size === 'full' ? undefined : m.sizes[size];
  const chosen: Candidate = stored
    ? { url: uploadsUrl(stored.file), width: stored.width, height: stored.height }
    : (full ?? { url: m.url, width: 0, height: 0 });
  if (chosen.width === 0 || chosen.height === 0) {
    return { src: chosen.url, srcset: '', sizes: sizesAttr ?? '', width: 0, height: 0, sources: [] };
  }
  const candidates: Candidate[] = [];
  if (full) candidates.push(full);
  for (const s of Object.values(m.sizes)) candidates.push({ url: uploadsUrl(s.file), width: s.width, height: s.height });
  const byWidth = new Map<number, Candidate>();
  for (const c of candidates) {
    if (c.width > 0 && c.height > 0 && sameRatio(c, chosen) && !byWidth.has(c.width)) byWidth.set(c.width, c);
  }
  byWidth.set(chosen.width, chosen);
  const srcset = [...byWidth.values()]
    .sort((a, b) => a.width - b.width)
    .map((c) => `${c.url} ${c.width}w`)
    .join(', ');
  return {
    src: chosen.url,
    srcset,
    sizes: sizesAttr ?? `(max-width: ${chosen.width}px) 100vw, ${chosen.width}px`,
    width: chosen.width,
    height: chosen.height,
    sources: [],
  };
}

/**
 * imageSources through the `media.image_sources` filter (9.7), for a renderer that resolves a page's images before
 * its synchronous render: the image-optimizer adds `<picture>` sources for its variants here.
 */
export async function filteredImageSources(m: MediaInfo, size: ImageSizeName, sizesAttr?: string): Promise<ImageSources> {
  return applyFilters('media.image_sources', imageSources(m, size, sizesAttr), { media: m, size });
}

/** A generated size: `<slug>-<6 random>-<w>x<h>.<ext>`. Its name never changes content, so it is cached for a year. */
const SIZE_FILE_RE = /-[a-z0-9]{6}-\d+x\d+\.[a-z0-9]+$/;

/** Sets the headers of 13.6 and 14.7 on a file under `/uploads`. */
function setUploadHeaders(res: Response, path: string): void {
  const mime = SERVED_CONTENT_TYPES[extname(path).slice(1).toLowerCase()] ?? 'application/octet-stream';
  res.setHeader('Content-Type', mime.startsWith('text/') ? `${mime}; charset=utf-8` : mime);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  uploadHeaders(res, mime);
  res.setHeader('Cache-Control', SIZE_FILE_RE.test(path) ? 'public, max-age=31536000, immutable' : 'public, max-age=86400');
}

/**
 * `/uploads/*` (8.1 step 6, 13.6): express.static over `uploads/` with dot-files denied (so `.trash/` and the
 * temporary `.part` files are never served), no index, no fall-through, and the sandbox CSP, `nosniff` and
 * `Content-Disposition: attachment` for anything that is not an image, video or audio file.
 */
export function serveUploads(uploadsDir: string): RequestHandler {
  return express.static(uploadsDir, {
    dotfiles: 'deny',
    index: false,
    fallthrough: false,
    redirect: false,
    etag: true,
    lastModified: true,
    setHeaders: setUploadHeaders,
  });
}
