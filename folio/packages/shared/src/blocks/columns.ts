// `core/columns` (PLAN 4.5): a row of `core/column` children sized by integer ratios. It writes
// `style="--fo-cols:2fr 1fr;--fo-gap:var(--fo-space-l)"` and the classes `fo-stack-<stackBelow>` and
// `fo-valign-<vAlign>`; the columns stack below the chosen container width (blocks.css).
import { z } from 'zod';
import type { BlockDef } from '../registry/types.js';
import { html } from '../render/html.js';
import { blockAttrs, spaceValue } from '../render/style.js';
import { newBlockId } from '../schema/ids.js';
import { spaceRefSchema } from '../schema/style.js';
import type { Block } from '../schema/types.js';
import { boolAttr, enumAttr, pickStyle, supportsOf } from './common.js';

/** The block type name. */
export const blockType = 'core/columns';

const STYLE = ['color', 'spacing', 'width', 'anchor', 'className', 'hideOn'] as const;

/** The ratio presets of the editor (4.5). */
export const RATIO_PRESETS: readonly (readonly number[])[] = [[1, 1], [1, 2], [2, 1], [1, 1, 1], [1, 2, 1], [1, 1, 1, 1]];

export const columnsAttrs = z.strictObject({
  ratios: z.array(z.int().min(1).max(12)).min(2).max(4).default(() => [1, 1]),
  gap: spaceRefSchema.default('l'),
  stackBelow: enumAttr(['tablet', 'mobile', 'never'], 'mobile'),
  vAlign: enumAttr(['top', 'center', 'bottom', 'stretch'], 'top'),
  reverseOnStack: boolAttr(false),
  ...pickStyle(STYLE),
});

export type ColumnsAttrs = z.infer<typeof columnsAttrs>;

/** An empty `core/column` with a new id. */
export function emptyColumn(): Block {
  return { id: newBlockId(), type: 'core/column', attrs: { vAlign: 'inherit' }, inner: [] };
}

/** The block definition. */
export const definition: BlockDef<ColumnsAttrs> = {
  type: blockType,
  title: 'blocks.columns.title',
  description: 'blocks.columns.description',
  category: 'layout',
  icon: 'columns-2',
  keywords: ['columns', 'row', 'layout', 'side by side'],
  version: 1,
  attrs: columnsAttrs,
  defaults: () => columnsAttrs.parse({}),
  supports: supportsOf(STYLE),
  translatable: [],
  container: {
    orientation: 'horizontal',
    allowedChildren: ['core/column'],
    minChildren: 2,
    maxChildren: 4,
    defaultInner: () => [emptyColumn(), emptyColumn()],
  },
  render(block, _ctx, inner) {
    const a = block.attrs;
    const cls = [`fo-stack-${a.stackBelow}`, `fo-valign-${a.vAlign}`];
    if (a.reverseOnStack) cls.push('fo-reverse-on-stack');
    const cols = a.ratios.map((r) => `${Math.min(12, Math.max(1, Math.trunc(r)))}fr`).join(' ');
    return html`<div${blockAttrs(definition, a, { class: cls, style: { '--fo-cols': cols, '--fo-gap': spaceValue(a.gap) ?? '0' } })}>${inner}</div>`;
  },
};
