// `core/site-logo` (PLAN 4.5): the logo from the site settings at `width` CSS pixels (`--fo-logo-width`), linked
// to the home page; without a logo it shows the site title when `fallbackToTitle` is on.
import { z } from 'zod';
import type { BlockDef } from '../registry/types.js';
import { EMPTY, html, type SafeHtml } from '../render/html.js';
import { blockAttrs } from '../render/style.js';
import { boolAttr, homeUrl, intAttr, pickStyle, supportsOf } from './common.js';
import { imgMarkup } from './images.js';

/** The block type name. */
export const blockType = 'core/site-logo';

const STYLE = ['className'] as const;

export const siteLogoAttrs = z.strictObject({
  width: intAttr(32, 400, 120),
  link: boolAttr(true),
  fallbackToTitle: boolAttr(true),
  ...pickStyle(STYLE),
});

export type SiteLogoAttrs = z.infer<typeof siteLogoAttrs>;

/** The block definition. */
export const definition: BlockDef<SiteLogoAttrs> = {
  type: blockType,
  title: 'blocks.site-logo.title',
  description: 'blocks.site-logo.description',
  category: 'site',
  icon: 'badge',
  keywords: ['logo', 'brand', 'site logo'],
  version: 1,
  attrs: siteLogoAttrs,
  defaults: () => siteLogoAttrs.parse({}),
  supports: supportsOf(STYLE),
  translatable: [],
  dynamic: true,
  render(block, ctx) {
    const a = block.attrs;
    // `width` here is the logo width, not the style attribute of 4.3, so only className goes to blockAttrs.
    const style = a.className === undefined ? {} : { className: a.className };
    const m = ctx.site.logoMediaId === null ? undefined : ctx.media(ctx.site.logoMediaId);
    const link = (body: SafeHtml): SafeHtml => (a.link ? html`<a href="${homeUrl(ctx)}" rel="home">${body}</a>` : body);
    if (m === undefined) {
      if (!a.fallbackToTitle || ctx.site.title.trim() === '') return EMPTY;
      return html`<p${blockAttrs(definition, style, { class: ['fo-site-logo-text'] })}>${link(html`${ctx.site.title}`)}</p>`;
    }
    const width = Math.min(400, Math.max(32, Math.round(a.width)));
    const src = ctx.imageSources(m, 'medium', `${width}px`);
    const img = imgMarkup(src, ctx, { alt: ctx.site.title, eager: false });
    return html`<div${blockAttrs(definition, style, { style: { '--fo-logo-width': `${width}px` } })}>${link(img)}</div>`;
  },
};
