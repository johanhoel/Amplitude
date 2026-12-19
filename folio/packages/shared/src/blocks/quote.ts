// `core/quote` (PLAN 4.5): `<blockquote>` with its paragraphs and an optional `<cite>`; `variant: 'pull'` adds
// `fo-quote-pull` for a pull quote.
import { z } from 'zod';
import type { BlockDef } from '../registry/types.js';
import { html } from '../render/html.js';
import { blockAttrs } from '../render/style.js';
import { renderInline, renderParagraphs } from '../richtext/render.js';
import { paragraphsSchema } from '../richtext/schema.js';
import { newBlockId } from '../schema/ids.js';
import { enumAttr, inlineAttr, modifier, pickStyle, supportsOf } from './common.js';

/** The block type name. */
export const blockType = 'core/quote';

const STYLE = ['color', 'spacing', 'fontSize', 'textAlign', 'anchor', 'className', 'hideOn'] as const;

export const quoteAttrs = z.strictObject({
  body: paragraphsSchema().default(() => [{ type: 'paragraph' as const }]),
  cite: inlineAttr(),
  variant: enumAttr(['default', 'pull'], 'default'),
  ...pickStyle(STYLE),
});

export type QuoteAttrs = z.infer<typeof quoteAttrs>;

/** The block definition. */
export const definition: BlockDef<QuoteAttrs> = {
  type: blockType,
  title: 'blocks.quote.title',
  description: 'blocks.quote.description',
  category: 'text',
  icon: 'quote',
  keywords: ['quote', 'blockquote', 'citation', 'pull quote'],
  version: 1,
  attrs: quoteAttrs,
  defaults: () => quoteAttrs.parse({}),
  supports: supportsOf(STYLE),
  richText: {
    body: { kind: 'paragraphs', placeholder: 'blocks.quote.placeholder' },
    cite: { kind: 'inline', placeholder: 'blocks.quote.cite_placeholder' },
  },
  translatable: ['body', 'cite'],
  transforms: [
    {
      to: 'core/paragraph',
      convert: (b) =>
        [...b.attrs.body.map((p) => p.content ?? []), ...(b.attrs.cite.length > 0 ? [b.attrs.cite] : [])].map((text, i) => ({
          id: i === 0 ? b.id : newBlockId(),
          type: 'core/paragraph',
          attrs: { text },
        })),
    },
  ],
  render(block, ctx) {
    const a = block.attrs;
    const variant = modifier('quote', a.variant, 'default');
    const cite = a.cite.length > 0 ? html`<cite>${renderInline(a.cite, ctx)}</cite>` : '';
    return html`<blockquote${blockAttrs(definition, a, { class: variant ? [variant] : [] })}>${renderParagraphs(a.body, ctx)}${cite}</blockquote>`;
  },
};
