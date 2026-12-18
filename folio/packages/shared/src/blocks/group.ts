// `core/group` (PLAN 4.5): children in a stack, a row or a grid, spaced by `gap` (`--fo-gap`). Grid columns go to
// `--fo-grid-cols`; the grid drops to two columns on a tablet and one on a phone (blocks.css).
import { z } from 'zod';
import type { BlockDef } from '../registry/types.js';
import { html } from '../render/html.js';
import { blockAttrs, spaceValue } from '../render/style.js';
import { spaceRefSchema } from '../schema/style.js';
import { boolAttr, enumAttr, intAttr, modifier, pickStyle, supportsOf } from './common.js';

/** The block type name. */
export const blockType = 'core/group';

const STYLE = ['color', 'spacing', 'width', 'anchor', 'className', 'hideOn'] as const;

export const groupAttrs = z.strictObject({
  layout: enumAttr(['stack', 'row', 'grid'], 'stack'),
  gap: spaceRefSchema.default('m'),
  justify: enumAttr(['start', 'center', 'end', 'space-between'], 'start'),
  align: enumAttr(['start', 'center', 'end', 'stretch'], 'stretch'),
  wrap: boolAttr(true),
  gridColumns: intAttr(2, 6, 3),
  ...pickStyle(STYLE),
});

export type GroupAttrs = z.infer<typeof groupAttrs>;

/** The block definition. */
export const definition: BlockDef<GroupAttrs> = {
  type: blockType,
  title: 'blocks.group.title',
  description: 'blocks.group.description',
  category: 'layout',
  icon: 'group',
  keywords: ['group', 'row', 'stack', 'grid', 'container'],
  version: 1,
  attrs: groupAttrs,
  defaults: () => groupAttrs.parse({}),
  supports: supportsOf(STYLE),
  translatable: [],
  container: {
    orientation: (a) => (a.layout === 'stack' ? 'vertical' : 'horizontal'),
    deniedChildren: ['core/column'],
  },
  render(block, _ctx, inner) {
    const a = block.attrs;
    const cls = [
      modifier('layout', a.layout, 'stack'),
      modifier('justify', a.justify, 'start'),
      modifier('align', a.align, 'stretch'),
      a.layout === 'row' && !a.wrap ? 'fo-nowrap' : null,
    ].filter((c): c is string => c !== null);
    const style: Record<string, string> = { '--fo-gap': spaceValue(a.gap) ?? '0' };
    if (a.layout === 'grid') style['--fo-grid-cols'] = String(a.gridColumns);
    return html`<div${blockAttrs(definition, a, { class: cls, style })}>${inner}</div>`;
  },
};
