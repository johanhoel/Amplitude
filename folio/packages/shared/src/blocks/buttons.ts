// `core/buttons` (PLAN 4.5): a row of `core/button` children that wraps; `stack: 'mobile'` puts them under each
// other on a phone container.
import { z } from 'zod';
import type { BlockDef } from '../registry/types.js';
import { html } from '../render/html.js';
import { blockAttrs } from '../render/style.js';
import { newBlockId } from '../schema/ids.js';
import { enumAttr, modifier, pickStyle, supportsOf } from './common.js';

/** The block type name. */
export const blockType = 'core/buttons';

const STYLE = ['spacing', 'anchor', 'className', 'hideOn'] as const;

export const buttonsAttrs = z.strictObject({
  justify: enumAttr(['start', 'center', 'end', 'space-between'], 'start'),
  stack: enumAttr(['never', 'mobile'], 'never'),
  ...pickStyle(STYLE),
});

export type ButtonsAttrs = z.infer<typeof buttonsAttrs>;

/** The block definition. */
export const definition: BlockDef<ButtonsAttrs> = {
  type: blockType,
  title: 'blocks.buttons.title',
  description: 'blocks.buttons.description',
  category: 'layout',
  icon: 'rectangle-horizontal',
  keywords: ['buttons', 'call to action', 'cta', 'link'],
  version: 1,
  attrs: buttonsAttrs,
  defaults: () => buttonsAttrs.parse({}),
  supports: supportsOf(STYLE),
  translatable: [],
  container: {
    orientation: 'horizontal',
    allowedChildren: ['core/button'],
    defaultInner: () => [{ id: newBlockId(), type: 'core/button', attrs: {} }],
  },
  render(block, _ctx, inner) {
    const a = block.attrs;
    const cls = [modifier('justify', a.justify, 'start'), modifier('stack', a.stack, 'never')].filter(
      (c): c is string => c !== null,
    );
    return html`<div${blockAttrs(definition, a, { class: cls })}>${inner}</div>`;
  },
};
