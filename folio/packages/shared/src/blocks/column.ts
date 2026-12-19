// `core/column` (PLAN 4.5): one column of `core/columns`. Columns are added and removed through the parent's
// ratios (`setColumnsCount` in the editor), so the block is not in the library.
import { z } from 'zod';
import type { BlockDef } from '../registry/types.js';
import { html } from '../render/html.js';
import { blockAttrs } from '../render/style.js';
import { enumAttr, modifier, pickStyle, supportsOf } from './common.js';

/** The block type name. */
export const blockType = 'core/column';

const STYLE = ['color', 'spacing', 'anchor', 'className'] as const;

export const columnAttrs = z.strictObject({
  vAlign: enumAttr(['inherit', 'top', 'center', 'bottom'], 'inherit'),
  ...pickStyle(STYLE),
});

export type ColumnAttrs = z.infer<typeof columnAttrs>;

/** The block definition. */
export const definition: BlockDef<ColumnAttrs> = {
  type: blockType,
  title: 'blocks.column.title',
  description: 'blocks.column.description',
  category: 'layout',
  icon: 'rectangle-vertical',
  keywords: ['column'],
  version: 1,
  attrs: columnAttrs,
  defaults: () => columnAttrs.parse({}),
  supports: supportsOf(STYLE),
  translatable: [],
  container: { orientation: 'vertical', deniedChildren: ['core/columns', 'core/section', 'core/column'] },
  allowedParents: ['core/columns'],
  inserter: false,
  render(block, _ctx, inner) {
    const a = block.attrs;
    const v = modifier('valign', a.vAlign, 'inherit');
    return html`<div${blockAttrs(definition, a, { class: v ? [v] : [] })}>${inner}</div>`;
  },
};
