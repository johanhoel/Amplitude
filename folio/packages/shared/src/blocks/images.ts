// Responsive image markup for core/image, core/gallery and core/cover (PLAN 4.5, 13.6, templates.md 2.6): the
// `sizes` of the slot an image sits in, the eager first image, and the <img> or <picture> element.
import { attrs, html, type SafeHtml } from '../render/html.js';
import { styleVars } from '../render/style.js';
import type { ImageSizeName, ImageSources, MediaInfo, RenderContext } from '../render/types.js';
import { safeUrl } from '../render/url.js';
import type { Block } from '../schema/types.js';
import { percent } from './common.js';

/** A CSS length the theme tokens give: `42rem`, `1152px`. */
interface Length {
  n: number;
  unit: 'rem' | 'em' | 'px';
}

/**
 * Where an image sits: the widest its container gets (`cap`, null for the viewport) and the share of that width
 * it takes on a desktop, tablet and phone container (columns, grids and galleries split it; a row that stacks
 * gives the whole width back).
 */
export interface ImageSlot {
  cap: Length | null;
  desktop: number;
  tablet: number;
  mobile: number;
}

/** Breakpoints of 4.3 as `sizes` writes them (templates.md 2.6): tablet from 600 px, desktop from 1024 px. */
const TABLET_PX = 600;
const DESKTOP_PX = 1024;
const REM_PX = 16;

function parseLength(s: string | undefined): Length | null {
  const m = /^(\d+(?:\.\d+)?)(rem|em|px)$/.exec((s ?? '').trim());
  if (m === null) return null;
  const n = Number(m[1]);
  return n > 0 ? { n, unit: m[2] as Length['unit'] } : null;
}

function px(l: Length): number {
  return l.unit === 'px' ? l.n : l.n * REM_PX;
}

function minLength(a: Length | null, b: Length | null): Length | null {
  if (a === null) return b;
  if (b === null) return a;
  return px(b) < px(a) ? b : a;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function lengthText(l: Length, share: number): string {
  return `${round2(l.n * share)}${l.unit}`;
}

// Ancestor chains of every block of a document, built once per ctx.root.
const chainCache = new WeakMap<readonly Block[], Map<string, Block[]>>();

function chains(root: readonly Block[]): Map<string, Block[]> {
  const cached = chainCache.get(root);
  if (cached !== undefined) return cached;
  const out = new Map<string, Block[]>();
  const visit = (blocks: readonly Block[], parents: Block[], depth: number): void => {
    if (depth > 16 || !Array.isArray(blocks)) return;
    for (const b of blocks) {
      if (typeof b !== 'object' || b === null || typeof b.id !== 'string') continue;
      const chain = [...parents, b];
      if (!out.has(b.id)) out.set(b.id, chain);
      if (Array.isArray(b.inner)) visit(b.inner, chain, depth + 1);
    }
  };
  visit(root, [], 0);
  chainCache.set(root, out);
  return out;
}

type Width = 'content' | 'wide' | 'full';

function widthOf(b: Block): Width | null {
  const w = b.attrs['width'];
  if (w === 'content' || w === 'wide' || w === 'full') return w;
  // core/section and core/cover default to full (4.5); stored attributes may leave the default out.
  return b.type === 'core/section' || b.type === 'core/cover' ? 'full' : null;
}

function int(v: unknown, fallback: number, min: number, max: number): number {
  return typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max ? v : fallback;
}

/**
 * The slot of a block from its ancestors in ctx.root: the width rules of the flow containers (the content area,
 * sections, covers) while the block still has a whole row, then the shares of columns and grids. A block that is
 * not in ctx.root (a pattern's block, an editor preview) gets the slot of a top-level block with its own width.
 */
export function slotFor(block: Block, ctx: Pick<RenderContext, 'root' | 'tokens'>): ImageSlot {
  const content = parseLength(ctx.tokens?.layout?.contentWidth);
  const wide = parseLength(ctx.tokens?.layout?.wideWidth);
  const chain = (Array.isArray(ctx.root) ? chains(ctx.root).get(block.id) : undefined) ?? [block];
  const slot: ImageSlot = { cap: null, desktop: 1, tablet: 1, mobile: 1 };
  let childDefault: Width = 'content';
  chain.forEach((b, i) => {
    if (slot.desktop === 1 && slot.tablet === 1 && slot.mobile === 1) {
      const w = widthOf(b) ?? childDefault;
      if (w === 'wide') slot.cap = minLength(slot.cap, wide);
      else if (w === 'content') slot.cap = minLength(slot.cap, content);
    }
    const next = chain[i + 1];
    if (next === undefined) return;
    childDefault = 'full';
    switch (b.type) {
      case 'core/section': {
        const inner = b.attrs['innerWidth'];
        childDefault = inner === 'wide' || inner === 'full' ? inner : 'content';
        break;
      }
      case 'core/cover':
        childDefault = 'content';
        break;
      case 'core/columns': {
        const ratios = Array.isArray(b.attrs['ratios']) ? (b.attrs['ratios'] as unknown[]) : [1, 1];
        const nums = ratios.map((r) => int(r, 1, 1, 12));
        const index = (b.inner ?? []).indexOf(next);
        const sum = nums.reduce((a, c) => a + c, 0);
        const share = index >= 0 && sum > 0 ? (nums[index] ?? 1) / sum : 1 / Math.max(1, nums.length);
        const stack = b.attrs['stackBelow'];
        slot.desktop *= share;
        if (stack === 'never') {
          slot.tablet *= share;
          slot.mobile *= share;
        } else if (stack !== 'tablet') {
          slot.tablet *= share;
        }
        break;
      }
      case 'core/group':
        if (b.attrs['layout'] === 'grid') {
          const cols = int(b.attrs['gridColumns'], 3, 2, 6);
          slot.desktop /= cols;
          slot.tablet /= Math.min(cols, 2);
        }
        break;
      default:
        break;
    }
  });
  return slot;
}

/** The share a gallery item takes of the gallery's slot (blocks.css: one column below 600 px up to 3 columns). */
export function gallerySlot(slot: ImageSlot, columns: number): ImageSlot {
  return {
    cap: slot.cap,
    desktop: slot.desktop / columns,
    tablet: slot.tablet / Math.min(columns, 3),
    mobile: slot.mobile / (columns >= 4 ? 2 : 1),
  };
}

/**
 * The `sizes` attribute of a slot: for each viewport range, the slot's width (the cap times the share once the
 * viewport is wider than the cap, else a share of the viewport), never wider than the file itself (`filePx`), from
 * the widest range down, with equal neighbours merged. `(min-width: 72rem) 36rem, (min-width: 600px) 50vw, 100vw`.
 */
export function sizesFor(slot: ImageSlot, filePx?: number): string {
  const capPx = slot.cap === null ? null : px(slot.cap);
  const shareAt = (v: number): number => (v >= DESKTOP_PX ? slot.desktop : v >= TABLET_PX ? slot.tablet : slot.mobile);
  const points = new Set<number>([DESKTOP_PX, TABLET_PX]);
  if (capPx !== null) points.add(capPx);
  if (filePx !== undefined && filePx > 0) {
    for (const [share, lo, hi] of [
      [slot.desktop, DESKTOP_PX, Infinity],
      [slot.tablet, TABLET_PX, DESKTOP_PX],
      [slot.mobile, 0, TABLET_PX],
    ] as const) {
      const at = Math.ceil(filePx / share);
      if (at > lo && at < hi && (capPx === null || at < capPx)) points.add(at);
    }
  }
  const bounds = [...points].sort((a, b) => b - a);
  bounds.push(0);
  const label = (v: number): string =>
    capPx !== null && v === capPx && slot.cap !== null ? `${slot.cap.n}${slot.cap.unit}` : `${Math.round(v)}px`;
  const entries: { lo: number; value: string }[] = [];
  for (const lo of bounds) {
    const share = shareAt(lo);
    let value: string;
    if (capPx !== null && slot.cap !== null && lo >= capPx) {
      value = filePx !== undefined && filePx > 0 && capPx * share >= filePx ? `${filePx}px` : lengthText(slot.cap, share);
    } else {
      value = filePx !== undefined && filePx > 0 && lo > 0 && lo * share >= filePx ? `${filePx}px` : `${Math.round(share * 100)}vw`;
    }
    const last = entries[entries.length - 1];
    if (last !== undefined && last.value === value) last.lo = lo;
    else entries.push({ lo, value });
  }
  return entries.map((e) => (e.lo === 0 ? e.value : `(min-width: ${label(e.lo)}) ${e.value}`)).join(', ');
}

// The first image-like block of each document (4.5, 13.6), found once per ctx.root.
const firstCache = new WeakMap<readonly Block[], string | null>();

function isImageLike(b: Block): boolean {
  const a = b.attrs ?? {};
  switch (b.type) {
    case 'core/image':
      return typeof a['mediaId'] === 'number' || (typeof a['externalUrl'] === 'string' && a['externalUrl'] !== '');
    case 'core/gallery':
      return Array.isArray(a['items']) && a['items'].length > 0;
    case 'core/cover':
      return typeof a['mediaId'] === 'number';
    default:
      return false;
  }
}

function firstImageLike(root: readonly Block[]): string | null {
  if (firstCache.has(root)) return firstCache.get(root) ?? null;
  let found: string | null = null;
  const visit = (blocks: readonly Block[], depth: number): void => {
    if (depth > 16 || !Array.isArray(blocks)) return;
    for (const b of blocks) {
      if (found !== null) return;
      if (typeof b !== 'object' || b === null) continue;
      if (isImageLike(b)) {
        found = b.id;
        return;
      }
      if (Array.isArray(b.inner)) visit(b.inner, depth + 1);
    }
  };
  visit(root, 0);
  firstCache.set(root, found);
  return found;
}

/**
 * True for the one image-like block that loads eagerly with `fetchpriority="high"`: the first image, gallery or
 * cover of the document in document order (containers render after their children, so render order cannot tell),
 * unless the page already showed one (`ctx.firstImageDone`, the featured image of a single). Sets
 * ctx.firstImageDone when it answers true. A block outside ctx.root counts in render order.
 */
export function takeEager(block: Block, ctx: Pick<RenderContext, 'root' | 'firstImageDone'>): boolean {
  if (ctx.firstImageDone) return false;
  const first = Array.isArray(ctx.root) ? firstImageLike(ctx.root) : null;
  if (first !== null && first !== block.id) return false;
  ctx.firstImageDone = true;
  return true;
}

/** The width of the file a size names: the generated size, else the original (smaller than that size, or `full`). */
export function fileWidth(m: MediaInfo, size: ImageSizeName): number | undefined {
  const w = size === 'full' ? undefined : m.sizes[size]?.width;
  return w ?? (m.width ?? undefined);
}

/** Only URLs the link check accepts reach `srcset`; a candidate that fails is dropped. */
function cleanSrcset(srcset: string): string {
  return srcset
    .split(',')
    .map((c) => c.trim())
    .filter((c) => {
      const [url, descriptor, extra] = c.split(/\s+/);
      return url !== undefined && safeUrl(url) === url && extra === undefined && (descriptor === undefined || /^\d+(\.\d+)?[wx]$/.test(descriptor));
    })
    .join(', ');
}

export interface ImgOptions {
  alt: string;
  eager: boolean;
  /** `object-position` from a focal point, for cropped images. */
  focal?: { x: number; y: number } | null;
  className?: string;
}

/**
 * An `<img>` from ctx.imageSources (4.8 rule 2: never from attributes) with srcset, sizes, width, height,
 * `loading`, `fetchpriority` on the eager one and `decoding="async"`; a `<picture>` with one `<source>` per format
 * when the image-optimizer filled `sources`; `draggable="false"` in the editor.
 */
export function imgMarkup(src: ImageSources, ctx: Pick<RenderContext, 'mode'>, o: ImgOptions): SafeHtml {
  const url = safeUrl(src.src);
  const srcset = cleanSrcset(src.srcset ?? '');
  const style = o.focal ? styleVars({ 'object-position': `${percent(o.focal.x)}% ${percent(o.focal.y)}%` }) : '';
  const img = html`<img${attrs({
    class: o.className ?? null,
    src: url,
    srcset: srcset === '' ? null : srcset,
    sizes: srcset === '' || !src.sizes ? null : src.sizes,
    width: src.width > 0 ? src.width : null,
    height: src.height > 0 ? src.height : null,
    alt: o.alt,
    loading: o.eager ? 'eager' : 'lazy',
    fetchpriority: o.eager ? 'high' : null,
    decoding: 'async',
    style: style === '' ? null : style,
    draggable: ctx.mode === 'editor' ? 'false' : null,
  })}>`;
  const sources = (src.sources ?? []).filter((s) => /^image\/[a-z0-9.+-]{1,40}$/.test(s.type) && cleanSrcset(s.srcset) !== '');
  if (sources.length === 0) return img;
  const tags = sources.map(
    (s) => html`<source${attrs({ type: s.type, srcset: cleanSrcset(s.srcset), sizes: src.sizes || null })}>`,
  );
  return html`<picture>${tags}${img}</picture>`;
}

/**
 * imageSources for a media item with the `sizes` of a slot. An image shown at its own width (`core/image` without
 * an aspect) never gets wider than its file, so `sizes` stops there; an image stretched over its box (`stretch`:
 * covers, cropped images and gallery items) takes the whole slot.
 */
export function sourcesFor(
  m: MediaInfo,
  size: ImageSizeName,
  slot: ImageSlot,
  ctx: Pick<RenderContext, 'imageSources'>,
  o: { stretch?: boolean } = {},
): ImageSources {
  return ctx.imageSources(m, size, sizesFor(slot, o.stretch === true ? undefined : fileWidth(m, size)));
}
