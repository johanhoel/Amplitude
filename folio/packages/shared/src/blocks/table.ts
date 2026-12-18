// `core/table` (PLAN 4.5): a table of inline rich text cells inside a `<figure>` that scrolls sideways on narrow
// screens. The first row can be a header row (`<th scope="col">`), the first column header cells
// (`<th scope="row">`) and the last row a footer row; the caption is the table's `<caption>`.
import { z } from 'zod';
import type { BlockDef } from '../registry/types.js';
import { EMPTY, html, type SafeHtml } from '../render/html.js';
import { blockAttrs } from '../render/style.js';
import type { RenderContext } from '../render/types.js';
import { renderInline } from '../richtext/render.js';
import { inlineSchema } from '../richtext/schema.js';
import type { Inline } from '../richtext/types.js';
import { boolAttr, inlineAttr, pickStyle, supportsOf } from './common.js';

/** The block type name. */
export const blockType = 'core/table';

const STYLE = ['color', 'spacing', 'width', 'anchor', 'className', 'hideOn'] as const;

export const TABLE_MAX_ROWS = 200;
export const TABLE_MAX_COLUMNS = 20;

const rowsSchema = z
  .array(z.array(inlineSchema()).min(1).max(TABLE_MAX_COLUMNS))
  .min(1)
  .max(TABLE_MAX_ROWS)
  .superRefine((rows, ctx) => {
    const width = rows[0]?.length ?? 0;
    rows.forEach((row, i) => {
      if (row.length !== width) {
        ctx.addIssue({ code: 'custom', path: [i], message: 'rows differ in length', params: { code: 'invalid', columns: width } });
      }
    });
  });

/** Three rows of two empty cells. */
function emptyRows(): Inline[][] {
  return [
    [[], []],
    [[], []],
    [[], []],
  ];
}

export const tableAttrs = z.strictObject({
  rows: rowsSchema.default(emptyRows),
  headRow: boolAttr(true),
  headCol: boolAttr(false),
  footRow: boolAttr(false),
  colAlign: z.array(z.enum(['start', 'center', 'end'])).max(TABLE_MAX_COLUMNS).default(() => []),
  caption: inlineAttr(),
  striped: boolAttr(false),
  ...pickStyle(STYLE),
});

export type TableAttrs = z.infer<typeof tableAttrs>;

function cell(tag: 'td' | 'th', scope: 'col' | 'row' | null, text: Inline, align: string | undefined, ctx: RenderContext): SafeHtml {
  const cls = align === 'center' || align === 'end' ? html` class="fo-ta-${align}"` : EMPTY;
  const scopeAttr = scope ? html` scope="${scope}"` : EMPTY;
  return tag === 'th'
    ? html`<th${scopeAttr}${cls}>${renderInline(text, ctx)}</th>`
    : html`<td${cls}>${renderInline(text, ctx)}</td>`;
}

/** The block definition. */
export const definition: BlockDef<TableAttrs> = {
  type: blockType,
  title: 'blocks.table.title',
  description: 'blocks.table.description',
  category: 'text',
  icon: 'table',
  keywords: ['table', 'rows', 'columns', 'data'],
  version: 1,
  attrs: tableAttrs,
  defaults: () => tableAttrs.parse({}),
  supports: supportsOf(STYLE),
  richText: { caption: { kind: 'inline', placeholder: 'blocks.table.caption_placeholder' } },
  translatable: ['rows.*.*', 'caption'],
  render(block, ctx) {
    const a = block.attrs;
    const rows = a.rows;
    const head = a.headRow && rows.length > 0 ? rows[0] : undefined;
    const bodyStart = head ? 1 : 0;
    const foot = a.footRow && rows.length > bodyStart ? rows[rows.length - 1] : undefined;
    const body = rows.slice(bodyStart, foot ? rows.length - 1 : rows.length);
    const row = (r: Inline[], kind: 'head' | 'body' | 'foot'): SafeHtml =>
      html`<tr>${r.map((c, i) => {
        if (kind === 'head') return cell('th', 'col', c, a.colAlign[i], ctx);
        if (i === 0 && a.headCol) return cell('th', 'row', c, a.colAlign[i], ctx);
        return cell('td', null, c, a.colAlign[i], ctx);
      })}</tr>`;
    const caption = a.caption.length > 0 ? html`<caption>${renderInline(a.caption, ctx)}</caption>` : EMPTY;
    const thead = head ? html`<thead>${row(head, 'head')}</thead>` : EMPTY;
    const tbody = body.length > 0 ? html`<tbody>${body.map((r) => row(r, 'body'))}</tbody>` : EMPTY;
    const tfoot = foot ? html`<tfoot>${row(foot, 'foot')}</tfoot>` : EMPTY;
    return html`<figure${blockAttrs(definition, a, { class: a.striped ? ['fo-table-striped'] : [] })}><table>${caption}${thead}${tbody}${tfoot}</table></figure>`;
  },
};
