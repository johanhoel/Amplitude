// `core/embed` (PLAN 4.5, 14.9, D63): a provider frame that loads only after a click. Every mode but `feed` and
// `email` renders the click-to-load placeholder; the frame `src` appears only in `data-folio-embed-src`, so no
// image, script or frame comes from the provider before the click. `/_folio/embed.js` swaps in the iframe.
// `embedPlaceholder` builds the same markup for ctx.embedPlaceholder (the extra-blocks map uses it).
import { z } from 'zod';
import type { BlockDef } from '../registry/types.js';
import { attrs, EMPTY, html, type SafeHtml } from '../render/html.js';
import { blockAttrs, styleVars } from '../render/style.js';
import type { RenderContext } from '../render/types.js';
import { safeUrl } from '../render/url.js';
import {
  buildEmbed,
  EMBED_ASPECTS,
  EMBED_FRAME_ORIGINS,
  EMBED_PROVIDER_MEDIA,
  EMBED_PROVIDER_NAMES,
  EMBED_PROVIDERS,
  isEmbedProvider,
} from '../util/embed.js';
import { inlineAttr, pickStyle, supportsOf, textAttr } from './common.js';
import { figcaption } from './image.js';

/** The block type name. */
export const blockType = 'core/embed';

const STYLE = ['width', 'spacing', 'anchor', 'className', 'hideOn'] as const;

export const embedAttrs = z.strictObject({
  url: z.string().max(2048).default(''),
  provider: z.enum(EMBED_PROVIDERS).nullable().default(null),
  embedId: z.string().max(2048).default(''),
  aspect: z.enum(EMBED_ASPECTS).default('16/9'),
  title: textAttr(200),
  caption: inlineAttr(),
  ...pickStyle(STYLE),
});

export type EmbedAttrs = z.infer<typeof embedAttrs>;

/** What ctx.embedPlaceholder takes (4.7). */
export interface EmbedPlaceholderInput {
  provider: string;
  src: string;
  url: string;
  title: string;
  aspect: string;
}

const ASPECT_RE = /^[1-9]\d{0,2}\/[1-9]\d{0,2}$/;

/** True when a frame `src` starts with one of the frame origins of the CSP (14.6), followed by a path. */
export function isFrameSrc(src: string): boolean {
  return EMBED_FRAME_ORIGINS.some((origin) => src.startsWith(`${origin}/`)) && safeUrl(src) === src;
}

/**
 * The `<div class="fo-embed-ph">` of the click-to-load markup: the provider notice, the load button and the
 * link to the provider's page, in the page language (`site` keys `embed.*`). Null when the provider is unknown,
 * the `src` is not on a frame origin, or the link fails the link check.
 */
export function embedPlaceholderBody(e: EmbedPlaceholderInput, ctx: Pick<RenderContext, 't'>): SafeHtml | null {
  if (!isEmbedProvider(e.provider) || !isFrameSrc(e.src)) return null;
  const url = safeUrl(e.url);
  if (url === '#') return null;
  const provider = EMBED_PROVIDER_NAMES[e.provider];
  const title = e.title.trim() !== '' ? e.title.trim() : ctx.t('embed.frame_title', { provider });
  const data = attrs({
    'data-folio-embed-src': e.src,
    'data-folio-embed-title': title,
    'data-folio-consent-embed': 'marketing',
  });
  const load = ctx.t(`embed.load_${EMBED_PROVIDER_MEDIA[e.provider]}`);
  return html`<div class="fo-embed-ph"${data}><p>${ctx.t('embed.notice', { provider })}</p><button type="button" data-folio-embed-load>${load}</button> <a href="${url}">${ctx.t('embed.open', { provider })}</a></div>`;
}

/** The `aspect-ratio` of an embed figure; anything but `<w>/<h>` gives 16/9. */
export function embedAspect(aspect: string): string {
  return ASPECT_RE.test(aspect) ? aspect : '16/9';
}

/**
 * The click-to-load markup of PLAN 4.5 for ctx.embedPlaceholder: `<figure class="fo-embed fo-embed--<provider>"
 * style="aspect-ratio:<aspect>">` around the placeholder body. EMPTY when the body is null.
 */
export function embedPlaceholder(e: EmbedPlaceholderInput, ctx: Pick<RenderContext, 't'>): SafeHtml {
  const body = embedPlaceholderBody(e, ctx);
  if (body === null) return EMPTY;
  const style = styleVars({ 'aspect-ratio': embedAspect(e.aspect) });
  return html`<figure class="fo-embed fo-embed--${e.provider}" style="${style}">${body}</figure>`;
}

/** The block definition. */
export const definition: BlockDef<EmbedAttrs> = {
  type: blockType,
  title: 'blocks.embed.title',
  description: 'blocks.embed.description',
  category: 'embed',
  icon: 'square-play',
  keywords: ['embed', 'youtube', 'vimeo', 'spotify', 'soundcloud', 'map', 'openstreetmap', 'google maps', 'video'],
  version: 1,
  attrs: embedAttrs,
  defaults: () => embedAttrs.parse({}),
  supports: supportsOf(STYLE),
  richText: { caption: { kind: 'inline', placeholder: 'blocks.embed.caption_placeholder' } },
  translatable: ['title', 'caption'],
  render(block, ctx) {
    const a = block.attrs;
    const info = a.provider === null ? null : buildEmbed(a.provider, a.embedId);
    if (info === null) return EMPTY;
    const provider = EMBED_PROVIDER_NAMES[info.provider];
    if (ctx.mode === 'feed' || ctx.mode === 'email') {
      const url = safeUrl(info.url);
      if (url === '#') return EMPTY;
      const label = a.title.trim() !== '' ? a.title.trim() : ctx.t('embed.open', { provider });
      return html`<p${blockAttrs(definition, a)}><a href="${url}">${label}</a></p>`;
    }
    const body = embedPlaceholderBody(
      { provider: info.provider, src: info.src, url: info.url, title: a.title, aspect: a.aspect },
      ctx,
    );
    if (body === null) return EMPTY;
    const cls = [`fo-embed--${info.provider}`];
    // A caption sits inside the figure; the aspect class lets blocks.css keep the frame box at its ratio then.
    if (a.caption.length > 0) cls.push(`fo-aspect-${a.aspect.replace('/', '-')}`);
    return html`<figure${blockAttrs(definition, a, { class: cls, style: { 'aspect-ratio': embedAspect(a.aspect) } })}>${body}${figcaption(a.caption, ctx)}</figure>`;
  },
};
