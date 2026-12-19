// `core/gallery` (PLAN 4.5): a grid of images with optional captions. Each item is an `<li>` holding a `<figure>`;
// `crop` gives every item the same box, cropped around the media focal point. Only the first item of a gallery
// that is the document's first image-like block loads eagerly.
import { z } from 'zod';
import type { BlockDef } from '../registry/types.js';
import { EMPTY, html } from '../render/html.js';
import { blockAttrs, spaceValue } from '../render/style.js';
import { safeUrl } from '../render/url.js';
import { spaceRefSchema } from '../schema/style.js';
import { boolAttr, enumAttr, inlineAttr, intAttr, pickStyle, supportsOf, textAttr } from './common.js';
import { figcaption, linkWrap } from './image.js';
import { gallerySlot, imgMarkup, slotFor, sourcesFor, takeEager } from './images.js';

/** The block type name. */
export const blockType = 'core/gallery';

const STYLE = ['width', 'spacing', 'anchor', 'className', 'hideOn'] as const;

export const GALLERY_MAX_ITEMS = 100;

export const galleryItem = z.strictObject({
  mediaId: z.int().min(1),
  alt: textAttr(500),
  caption: inlineAttr(),
});

export const galleryAttrs = z.strictObject({
  items: z.array(galleryItem).max(GALLERY_MAX_ITEMS).default(() => []),
  columns: intAttr(2, 6, 3),
  crop: boolAttr(true),
  gap: spaceRefSchema.default('s'),
  linkTo: enumAttr(['none', 'media'], 'none'),
  size: enumAttr(['medium', 'large'], 'medium'),
  caption: inlineAttr(),
  ...pickStyle(STYLE),
});

export type GalleryAttrs = z.infer<typeof galleryAttrs>;

/** The block definition. */
export const definition: BlockDef<GalleryAttrs> = {
  type: blockType,
  title: 'blocks.gallery.title',
  description: 'blocks.gallery.description',
  category: 'media',
  icon: 'images',
  keywords: ['gallery', 'images', 'photos', 'grid'],
  version: 1,
  attrs: galleryAttrs,
  defaults: () => galleryAttrs.parse({}),
  supports: supportsOf(STYLE),
  richText: { caption: { kind: 'inline', placeholder: 'blocks.gallery.caption_placeholder' } },
  translatable: ['items.*.alt', 'items.*.caption', 'caption'],
  render(block, ctx) {
    const a = block.attrs;
    const slot = gallerySlot(slotFor(block, ctx), a.columns);
    let eager = a.items.some((item) => ctx.media(item.mediaId) !== undefined) && takeEager(block, ctx);
    const items = [];
    for (const item of a.items) {
      const m = ctx.media(item.mediaId);
      if (m === undefined) continue;
      const src = sourcesFor(m, a.size, slot, ctx, { stretch: a.crop });
      const img = imgMarkup(src, ctx, { alt: item.alt !== '' ? item.alt : m.alt, eager, focal: a.crop ? m.focal : null });
      eager = false;
      const href = a.linkTo === 'media' ? safeUrl(m.url) : null;
      items.push(html`<li class="fo-gallery-item"><figure>${linkWrap(img, href, false)}${figcaption(item.caption, ctx)}</figure></li>`);
    }
    if (items.length === 0) return EMPTY;
    // Columns per container size, as gallerySlot assumes: all on a desktop, up to three on a tablet, two on a
    // phone for four or more.
    const style = {
      '--fo-gallery-cols': String(a.columns),
      '--fo-gallery-cols-tablet': String(Math.min(a.columns, 3)),
      '--fo-gallery-cols-mobile': String(a.columns >= 4 ? 2 : 1),
      '--fo-gap': spaceValue(a.gap) ?? '0',
    };
    return html`<figure${blockAttrs(definition, a, { class: a.crop ? ['fo-crop'] : [], style })}><ul class="fo-gallery-items">${items}</ul>${figcaption(a.caption, ctx, 'fo-gallery-caption')}</figure>`;
  },
};
