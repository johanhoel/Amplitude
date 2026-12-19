// `core/paragraph` (PLAN 4.5): one `<p>` of inline rich text.
import { z } from 'zod';
import type { BlockDef } from '../registry/types.js';
import { html } from '../render/html.js';
import { blockAttrs } from '../render/style.js';
import { renderInline } from '../richtext/render.js';
import { boolAttr, inlineAttr, pickStyle, supportsOf } from './common.js';

/** The block type name. */
export const blockType = 'core/paragraph';

const STYLE = ['color', 'spacing', 'fontSize', 'textAlign', 'anchor', 'className', 'hideOn'] as const;

export const paragraphAttrs = z.strictObject({
  text: inlineAttr(),
  dropCap: boolAttr(false),
  ...pickStyle(STYLE),
});

export type ParagraphAttrs = z.infer<typeof paragraphAttrs>;

/** The block definition. */
export const definition: BlockDef<ParagraphAttrs> = {
  type: blockType,
  title: 'blocks.paragraph.title',
  description: 'blocks.paragraph.description',
  category: 'text',
  icon: 'pilcrow',
  keywords: ['text', 'paragraph'],
  version: 1,
  attrs: paragraphAttrs,
  defaults: () => paragraphAttrs.parse({}),
  supports: supportsOf(STYLE),
  richText: { text: { kind: 'inline', placeholder: 'blocks.paragraph.placeholder' } },
  translatable: ['text'],
  transforms: [
    {
      to: 'core/heading',
      convert: (b) => [{ id: b.id, type: 'core/heading', attrs: { text: b.attrs.text, level: 2 } }],
    },
    {
      to: 'core/list',
      convert: (b) => [
        {
          id: b.id,
          type: 'core/list',
          attrs: {
            items: { type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'paragraph', content: b.attrs.text }] }] },
          },
        },
      ],
    },
    {
      to: 'core/quote',
      convert: (b) => [
        { id: b.id, type: 'core/quote', attrs: { body: [{ type: 'paragraph', content: b.attrs.text }], cite: [] } },
      ],
    },
  ],
  render(block, ctx) {
    const a = block.attrs;
    return html`<p${blockAttrs(definition, a, { class: a.dropCap ? ['fo-drop-cap'] : [] })}>${renderInline(a.text, ctx)}</p>`;
  },
};

