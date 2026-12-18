// `core/divider` (PLAN 4.5): an `<hr>` drawn as a line, three dots or a wide line (blocks.css and the theme).
import { z } from 'zod';
import type { BlockDef } from '../registry/types.js';
import { html } from '../render/html.js';
import { blockAttrs } from '../render/style.js';
import { enumAttr, modifier, pickStyle, supportsOf } from './common.js';

/** The block type name. */
export const blockType = 'core/divider';

const STYLE = ['color', 'spacing', 'className', 'hideOn'] as const;

export const dividerAttrs = z.strictObject({
  style: enumAttr(['line', 'dots', 'wide'], 'line'),
  ...pickStyle(STYLE),
});

export type DividerAttrs = z.infer<typeof dividerAttrs>;

/** The block definition. */
export const definition: BlockDef<DividerAttrs> = {
  type: blockType,
  title: 'blocks.divider.title',
  description: 'blocks.divider.description',
  category: 'layout',
  icon: 'minus',
  keywords: ['divider', 'separator', 'line', 'hr', 'rule'],
  version: 1,
  attrs: dividerAttrs,
  defaults: () => dividerAttrs.parse({}),
  supports: supportsOf(STYLE),
  translatable: [],
  render(block) {
    const a = block.attrs;
    const m = modifier('divider', a.style, 'line');
    return html`<hr${blockAttrs(definition, a, { class: m === null ? [] : [m] })}>`;
  },
};
