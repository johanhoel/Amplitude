// `core/search` (PLAN 4.5): a GET search form to the home page of the current language with an input named `s`.
// Empty label, placeholder and button text use the `site` strings; the label is visually hidden unless
// `showLabel` is on.
import { z } from 'zod';
import type { BlockDef } from '../registry/types.js';
import { attrs, html } from '../render/html.js';
import { blockAttrs } from '../render/style.js';
import { boolAttr, homeUrl, pickStyle, supportsOf, textAttr } from './common.js';

/** The block type name. */
export const blockType = 'core/search';

const STYLE = ['spacing', 'width', 'className'] as const;

export const searchAttrs = z.strictObject({
  label: textAttr(100),
  placeholder: textAttr(100),
  buttonText: textAttr(50),
  showLabel: boolAttr(false),
  postType: z.union([z.literal(''), z.string().regex(/^[a-z][a-z0-9_-]{0,31}$/)]).default(''),
  ...pickStyle(STYLE),
});

export type SearchAttrs = z.infer<typeof searchAttrs>;

/** The block definition. */
export const definition: BlockDef<SearchAttrs> = {
  type: blockType,
  title: 'blocks.search.title',
  description: 'blocks.search.description',
  category: 'site',
  icon: 'search',
  keywords: ['search', 'find', 'form'],
  version: 1,
  attrs: searchAttrs,
  defaults: () => searchAttrs.parse({}),
  supports: supportsOf(STYLE),
  translatable: ['label', 'placeholder', 'buttonText'],
  render(block, ctx) {
    const a = block.attrs;
    const id = `fo-search-${block.id}`;
    const label = a.label.trim() !== '' ? a.label : ctx.t('search.label');
    const button = a.buttonText.trim() !== '' ? a.buttonText : ctx.t('search.button');
    const value = ctx.page?.kind === 'search' ? (ctx.page.search ?? '') : '';
    const input = attrs({
      type: 'search',
      id,
      name: 's',
      placeholder: a.placeholder.trim() !== '' ? a.placeholder : null,
      value: value === '' ? null : value,
    });
    const postType = a.postType === '' ? '' : html`<input type="hidden" name="post_type" value="${a.postType}">`;
    return html`<form${blockAttrs(definition, a)} role="search" method="get" action="${homeUrl(ctx)}"><label${attrs({ for: id, class: a.showLabel ? null : 'fo-sr' })}>${label}</label><input${input}>${postType}<button type="submit">${button}</button></form>`;
  },
};
