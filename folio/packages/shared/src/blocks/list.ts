// `core/list` (PLAN 4.5): a bulleted or numbered list, nested up to 4 deep (4.2).
import { z } from 'zod';
import type { BlockDef } from '../registry/types.js';
import { EMPTY, html, joinHtml, type SafeHtml } from '../render/html.js';
import { blockAttrs } from '../render/style.js';
import type { RenderContext } from '../render/types.js';
import { renderInline, renderList } from '../richtext/render.js';
import { listSchema } from '../richtext/schema.js';
import type { Inline, ListJSON } from '../richtext/types.js';
import { newBlockId } from '../schema/ids.js';
import { pickStyle, supportsOf } from './common.js';

/** The block type name. */
export const blockType = 'core/list';

const STYLE = ['color', 'spacing', 'fontSize', 'anchor', 'className', 'hideOn'] as const;

/** One empty bullet item. */
function emptyList(): ListJSON {
  return { type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'paragraph' }] }] };
}

export const listAttrs = z.strictObject({
  items: listSchema().default(emptyList),
  ...pickStyle(STYLE),
});

export type ListAttrs = z.infer<typeof listAttrs>;

function itemsMarkup(list: ListJSON, ctx: RenderContext): SafeHtml[] {
  return list.content.map((item) => {
    const [first, ...nested] = item.content;
    return html`<li>${renderInline(first.content ?? [], ctx)}${nested.map((n) => renderList(n, ctx))}</li>`;
  });
}

/** The block definition. */
export const definition: BlockDef<ListAttrs> = {
  type: blockType,
  title: 'blocks.list.title',
  description: 'blocks.list.description',
  category: 'text',
  icon: 'list',
  keywords: ['bullet', 'numbered', 'ordered', 'list'],
  version: 1,
  attrs: listAttrs,
  defaults: () => listAttrs.parse({}),
  supports: supportsOf(STYLE),
  richText: { items: { kind: 'list', placeholder: 'blocks.list.placeholder' } },
  translatable: ['items'],
  transforms: [
    {
      to: 'core/paragraph',
      convert: (b) => {
        const texts: Inline[] = [];
        const collect = (l: ListJSON): void => {
          for (const item of l.content) {
            const [first, ...nested] = item.content;
            texts.push(first.content ?? []);
            nested.forEach(collect);
          }
        };
        collect(b.attrs.items);
        return texts.map((text, i) => ({ id: i === 0 ? b.id : newBlockId(), type: 'core/paragraph', attrs: { text } }));
      },
    },
  ],
  render(block, ctx) {
    const a = block.attrs;
    const items = joinHtml(itemsMarkup(a.items, ctx));
    if (a.items.type !== 'orderedList') return html`<ul${blockAttrs(definition, a)}>${items}</ul>`;
    const start = a.items.attrs?.start;
    const startAttr = typeof start === 'number' && start !== 1 ? html` start="${start}"` : EMPTY;
    return html`<ol${blockAttrs(definition, a)}${startAttr}>${items}</ol>`;
  },
};
