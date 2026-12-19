// `core/heading` (PLAN 4.5): `<h1>` to `<h6>` of inline rich text. The level is an attribute, so turning a
// paragraph into a heading leaves the text as it is (4.2).
import { z } from 'zod';
import type { BlockDef } from '../registry/types.js';
import { html } from '../render/html.js';
import { blockAttrs } from '../render/style.js';
import { renderInline } from '../richtext/render.js';
import { inlineAttr, intAttr, pickStyle, supportsOf } from './common.js';

/** The block type name. */
export const blockType = 'core/heading';

const STYLE = ['color', 'spacing', 'fontSize', 'textAlign', 'anchor', 'className', 'hideOn'] as const;

export const headingAttrs = z.strictObject({
  text: inlineAttr(),
  level: intAttr(1, 6, 2),
  ...pickStyle(STYLE),
});

export type HeadingAttrs = z.infer<typeof headingAttrs>;

/** The block definition. */
export const definition: BlockDef<HeadingAttrs> = {
  type: blockType,
  title: 'blocks.heading.title',
  description: 'blocks.heading.description',
  category: 'text',
  icon: 'heading',
  keywords: ['title', 'heading', 'subheading', 'h2'],
  version: 1,
  attrs: headingAttrs,
  defaults: () => headingAttrs.parse({}),
  supports: supportsOf(STYLE),
  richText: { text: { kind: 'inline', placeholder: 'blocks.heading.placeholder' } },
  translatable: ['text'],
  transforms: [{ to: 'core/paragraph', convert: (b) => [{ id: b.id, type: 'core/paragraph', attrs: { text: b.attrs.text } }] }],
  render(block, ctx) {
    const a = block.attrs;
    const level = Math.min(6, Math.max(1, Math.trunc(a.level)));
    return html`<h${level}${blockAttrs(definition, a)}>${renderInline(a.text, ctx)}</h${level}>`;
  },
};
