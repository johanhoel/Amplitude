// `core/spacer` (PLAN 4.5): empty space of a theme spacing step or a pixel height, as `--fo-spacer`.
import { z } from 'zod';
import type { BlockDef } from '../registry/types.js';
import { html } from '../render/html.js';
import { blockAttrs, spaceValue } from '../render/style.js';
import { spaceRefSchema } from '../schema/style.js';
import { pickStyle, supportsOf } from './common.js';

/** The block type name. */
export const blockType = 'core/spacer';

const STYLE = ['className', 'hideOn'] as const;

export const spacerAttrs = z.strictObject({
  height: z.union([spaceRefSchema, z.int().min(8).max(400)]).default('l'),
  ...pickStyle(STYLE),
});

export type SpacerAttrs = z.infer<typeof spacerAttrs>;

/** The block definition. */
export const definition: BlockDef<SpacerAttrs> = {
  type: blockType,
  title: 'blocks.spacer.title',
  description: 'blocks.spacer.description',
  category: 'layout',
  icon: 'move-vertical',
  keywords: ['spacer', 'space', 'gap', 'empty'],
  version: 1,
  attrs: spacerAttrs,
  defaults: () => spacerAttrs.parse({}),
  supports: supportsOf(STYLE),
  translatable: [],
  render(block) {
    const a = block.attrs;
    const value = typeof a.height === 'number' ? `${Math.min(400, Math.max(8, Math.trunc(a.height)))}px` : spaceValue(a.height);
    return html`<div${blockAttrs(definition, a, { style: { '--fo-spacer': value ?? '0' } })} aria-hidden="true"></div>`;
  },
};
