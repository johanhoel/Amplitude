// `core/cover` (PLAN 4.5): blocks over an image with a colour overlay. The image fills the cover through
// `object-fit` (blocks.css) and always writes `object-position` from the block's focal point, else the media's.
// The image is decoration, so its alt is empty; the overlay colour and opacity go to `--fo-overlay` and
// `--fo-overlay-opacity`.
import { z } from 'zod';
import type { BlockDef } from '../registry/types.js';
import { EMPTY, html } from '../render/html.js';
import { blockAttrs, colorValue } from '../render/style.js';
import { colorRefSchema, styleAttrShapes } from '../schema/style.js';
import { enumAttr, intAttr, mediaIdAttr, modifier, pickStyle, supportsOf } from './common.js';
import { imgMarkup, slotFor, sourcesFor, takeEager } from './images.js';
import { MIN_HEIGHTS } from './section.js';

/** The block type name. */
export const blockType = 'core/cover';

const STYLE = ['spacing', 'width', 'anchor', 'className', 'hideOn'] as const;

export const CONTENT_POSITIONS = [
  'top-start',
  'top-center',
  'top-end',
  'center-start',
  'center',
  'center-end',
  'bottom-start',
  'bottom-center',
  'bottom-end',
] as const;

const unit = z.number().min(0).max(1);

export const coverAttrs = z.strictObject({
  mediaId: mediaIdAttr,
  focal: z.strictObject({ x: unit, y: unit }).nullable().default(null),
  overlay: colorRefSchema.default('#000000'),
  overlayOpacity: intAttr(0, 100, 40),
  minHeight: enumAttr(MIN_HEIGHTS, '50vh'),
  contentPosition: enumAttr(CONTENT_POSITIONS, 'center'),
  tag: enumAttr(['div', 'section', 'header'], 'section'),
  textColor: enumAttr(['light', 'dark'], 'light'),
  ...pickStyle(STYLE),
  width: styleAttrShapes.width.unwrap().default('full'),
});

export type CoverAttrs = z.infer<typeof coverAttrs>;

/** The block definition. */
export const definition: BlockDef<CoverAttrs> = {
  type: blockType,
  title: 'blocks.cover.title',
  description: 'blocks.cover.description',
  category: 'media',
  icon: 'image-up',
  keywords: ['cover', 'hero', 'banner', 'background image', 'overlay'],
  version: 1,
  attrs: coverAttrs,
  defaults: () => coverAttrs.parse({}),
  supports: supportsOf(STYLE),
  translatable: [],
  container: { orientation: 'vertical', deniedChildren: ['core/section', 'core/cover', 'core/column'] },
  render(block, ctx, inner) {
    const a = block.attrs;
    const cls = [
      modifier('min-h', a.minHeight, 'auto'),
      modifier('pos', a.contentPosition, 'center'),
      modifier('text', a.textColor, 'light'),
    ].filter((c): c is string => c !== null);
    const style: Record<string, string> = {
      '--fo-overlay': colorValue(a.overlay) ?? '#000000',
      '--fo-overlay-opacity': String(Math.min(100, Math.max(0, Math.round(a.overlayOpacity))) / 100),
    };
    const m = a.mediaId === null ? undefined : ctx.media(a.mediaId);
    let img = EMPTY;
    if (m !== undefined) {
      const size = a.width === 'full' ? 'xlarge' : 'large';
      const src = sourcesFor(m, size, slotFor(block, ctx), ctx, { stretch: true });
      img = imgMarkup(src, ctx, { alt: '', eager: takeEager(block, ctx), focal: a.focal ?? m.focal, className: 'fo-cover-img' });
    }
    return html`<${a.tag}${blockAttrs(definition, a, { class: cls, style })}>${img}<span class="fo-cover-overlay" aria-hidden="true"></span><div class="fo-cover-inner">${inner}</div></${a.tag}>`;
  },
};
