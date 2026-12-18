// `core/site-tagline` (PLAN 4.5): the site tagline as a paragraph; nothing when the tagline is empty.
import { z } from 'zod';
import type { BlockDef } from '../registry/types.js';
import { EMPTY, html } from '../render/html.js';
import { blockAttrs } from '../render/style.js';
import { pickStyle, supportsOf } from './common.js';

/** The block type name. */
export const blockType = 'core/site-tagline';

const STYLE = ['color', 'fontSize', 'textAlign', 'className'] as const;

export const siteTaglineAttrs = z.strictObject({ ...pickStyle(STYLE) });

export type SiteTaglineAttrs = z.infer<typeof siteTaglineAttrs>;

/** The block definition. */
export const definition: BlockDef<SiteTaglineAttrs> = {
  type: blockType,
  title: 'blocks.site-tagline.title',
  description: 'blocks.site-tagline.description',
  category: 'site',
  icon: 'text',
  keywords: ['tagline', 'description', 'slogan'],
  version: 1,
  attrs: siteTaglineAttrs,
  defaults: () => siteTaglineAttrs.parse({}),
  supports: supportsOf(STYLE),
  translatable: [],
  dynamic: true,
  render(block, ctx) {
    const tagline = ctx.site.tagline.trim();
    if (tagline === '') return EMPTY;
    return html`<p${blockAttrs(definition, block.attrs)}>${tagline}</p>`;
  },
};
