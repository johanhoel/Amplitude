// `core/site-title` (PLAN 4.5): the site title, linked to the home page of the current language by default.
import { z } from 'zod';
import type { BlockDef } from '../registry/types.js';
import { html } from '../render/html.js';
import { blockAttrs } from '../render/style.js';
import { boolAttr, enumAttr, homeUrl, pickStyle, supportsOf } from './common.js';

/** The block type name. */
export const blockType = 'core/site-title';

const STYLE = ['color', 'fontSize', 'textAlign', 'className'] as const;

export const siteTitleAttrs = z.strictObject({
  tag: enumAttr(['p', 'h1'], 'p'),
  link: boolAttr(true),
  ...pickStyle(STYLE),
});

export type SiteTitleAttrs = z.infer<typeof siteTitleAttrs>;

/** The block definition. */
export const definition: BlockDef<SiteTitleAttrs> = {
  type: blockType,
  title: 'blocks.site-title.title',
  description: 'blocks.site-title.description',
  category: 'site',
  icon: 'type',
  keywords: ['site title', 'name', 'brand'],
  version: 1,
  attrs: siteTitleAttrs,
  defaults: () => siteTitleAttrs.parse({}),
  supports: supportsOf(STYLE),
  translatable: [],
  dynamic: true,
  render(block, ctx) {
    const a = block.attrs;
    const title = ctx.site.title;
    const body = a.link ? html`<a href="${homeUrl(ctx)}" rel="home">${title}</a>` : html`${title}`;
    return html`<${a.tag}${blockAttrs(definition, a)}>${body}</${a.tag}>`;
  },
};
