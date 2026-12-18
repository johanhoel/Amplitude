// `core/image` (PLAN 4.5): one image from the media library with an optional link and caption. `src`, `srcset`,
// `width` and `height` come from ctx.imageSources (4.8 rule 2), `sizes` from the slot the block sits in (images.ts).
// With `mediaId` null an https `externalUrl` renders a plain `<img src>`; any other value renders nothing.
import { z } from 'zod';
import type { BlockDef } from '../registry/types.js';
import { attrs, EMPTY, html, type SafeHtml } from '../render/html.js';
import { blockAttrs } from '../render/style.js';
import type { RenderContext } from '../render/types.js';
import { safeUrl } from '../render/url.js';
import { renderInline } from '../richtext/render.js';
import type { Inline } from '../richtext/types.js';
import {
  boolAttr,
  enumAttr,
  inlineAttr,
  isHttpsUrl,
  linkAttr,
  mediaIdAttr,
  modifier,
  pickStyle,
  supportsOf,
  textAttr,
} from './common.js';
import { imgMarkup, slotFor, sourcesFor, takeEager } from './images.js';

/** The block type name. */
export const blockType = 'core/image';

const STYLE = ['width', 'spacing', 'anchor', 'className', 'hideOn'] as const;

export const IMAGE_ASPECTS = ['auto', '1/1', '4/3', '3/2', '16/9', '3/4'] as const;

export const imageAttrs = z.strictObject({
  mediaId: mediaIdAttr,
  externalUrl: z.string().max(2048).default(''),
  alt: textAttr(500),
  decorative: boolAttr(false),
  caption: inlineAttr(),
  linkTo: enumAttr(['none', 'media', 'custom'], 'none'),
  href: linkAttr,
  newTab: boolAttr(false),
  size: enumAttr(['medium', 'large', 'xlarge', 'full'], 'large'),
  align: enumAttr(['none', 'start', 'center', 'end'], 'none'),
  aspect: enumAttr(IMAGE_ASPECTS, 'auto'),
  rounded: boolAttr(false),
  ...pickStyle(STYLE),
});

export type ImageAttrs = z.infer<typeof imageAttrs>;

/** `<a href>` around an image, with `target="_blank" rel="noopener"` for a new tab. */
export function linkWrap(img: SafeHtml, href: string | null, newTab: boolean): SafeHtml {
  if (href === null) return img;
  return html`<a${attrs({ href, target: newTab ? '_blank' : null, rel: newTab ? 'noopener' : null })}>${img}</a>`;
}

/** A `<figcaption>` for non-empty rich text, else nothing. */
export function figcaption(caption: Inline, ctx: RenderContext, className?: string): SafeHtml {
  if (caption.length === 0) return EMPTY;
  return html`<figcaption${attrs({ class: className ?? null })}>${renderInline(caption, ctx)}</figcaption>`;
}

/** The block definition. */
export const definition: BlockDef<ImageAttrs> = {
  type: blockType,
  title: 'blocks.image.title',
  description: 'blocks.image.description',
  category: 'media',
  icon: 'image',
  keywords: ['image', 'picture', 'photo'],
  version: 1,
  attrs: imageAttrs,
  defaults: () => imageAttrs.parse({}),
  supports: supportsOf(STYLE),
  richText: { caption: { kind: 'inline', placeholder: 'blocks.image.caption_placeholder' } },
  translatable: ['alt', 'caption'],
  render(block, ctx) {
    const a = block.attrs;
    const cls = [
      modifier('align', a.align, 'none'),
      a.aspect === 'auto' ? null : 'fo-has-aspect',
      a.rounded ? 'fo-rounded' : null,
    ].filter((c): c is string => c !== null);
    const style: Record<string, string> = a.aspect === 'auto' ? {} : { '--fo-aspect': a.aspect };
    let img: SafeHtml;
    let mediaUrl: string | null = null;
    if (a.mediaId !== null) {
      const m = ctx.media(a.mediaId);
      if (m === undefined) return EMPTY;
      const alt = a.decorative ? '' : a.alt !== '' ? a.alt : m.alt;
      const src = sourcesFor(m, a.size, slotFor(block, ctx), ctx, { stretch: a.aspect !== 'auto' });
      img = imgMarkup(src, ctx, { alt, eager: takeEager(block, ctx), focal: a.aspect === 'auto' ? null : m.focal });
      mediaUrl = safeUrl(m.url);
    } else if (a.externalUrl !== '' && isHttpsUrl(a.externalUrl) && safeUrl(a.externalUrl) !== '#') {
      const eager = takeEager(block, ctx);
      img = html`<img${attrs({
        src: safeUrl(a.externalUrl),
        alt: a.decorative ? '' : a.alt,
        loading: eager ? 'eager' : 'lazy',
        fetchpriority: eager ? 'high' : null,
        decoding: 'async',
        draggable: ctx.mode === 'editor' ? 'false' : null,
      })}>`;
      mediaUrl = safeUrl(a.externalUrl);
    } else {
      return EMPTY;
    }
    let href: string | null = null;
    if (a.linkTo === 'media') href = mediaUrl;
    else if (a.linkTo === 'custom' && a.href !== '') href = safeUrl(a.href, ctx);
    return html`<figure${blockAttrs(definition, a, { class: cls, style })}>${linkWrap(img, href, a.newTab)}${figcaption(a.caption, ctx)}</figure>`;
  },
};
