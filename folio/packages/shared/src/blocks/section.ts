// `core/section` (PLAN 4.5): a full-width band around blocks. `innerWidth` sets how wide its children run by
// default (`fo-inner-wide`, `fo-inner-full`), `minHeight` and `vAlign` size and place them.
import { z } from 'zod';
import type { BlockDef } from '../registry/types.js';
import { html } from '../render/html.js';
import { blockAttrs } from '../render/style.js';
import { styleAttrShapes } from '../schema/style.js';
import { enumAttr, modifier, pickStyle, supportsOf } from './common.js';

/** The block type name. */
export const blockType = 'core/section';

const STYLE = ['color', 'spacing', 'width', 'anchor', 'className', 'hideOn'] as const;

export const MIN_HEIGHTS = ['auto', '50vh', '75vh', '100vh'] as const;

export const sectionAttrs = z.strictObject({
  tag: enumAttr(['section', 'div', 'header', 'footer', 'aside'], 'section'),
  innerWidth: enumAttr(['content', 'wide', 'full'], 'content'),
  minHeight: enumAttr(MIN_HEIGHTS, 'auto'),
  vAlign: enumAttr(['top', 'center', 'bottom'], 'top'),
  ...pickStyle(STYLE),
  width: styleAttrShapes.width.unwrap().default('full'),
});

export type SectionAttrs = z.infer<typeof sectionAttrs>;

/** The block definition. */
export const definition: BlockDef<SectionAttrs> = {
  type: blockType,
  title: 'blocks.section.title',
  description: 'blocks.section.description',
  category: 'layout',
  icon: 'square',
  keywords: ['section', 'band', 'container', 'background', 'wrapper'],
  version: 1,
  attrs: sectionAttrs,
  defaults: () => sectionAttrs.parse({}),
  supports: supportsOf(STYLE),
  translatable: [],
  container: { orientation: 'vertical', deniedChildren: ['core/section', 'core/column'] },
  render(block, _ctx, inner) {
    const a = block.attrs;
    const cls = [
      modifier('inner', a.innerWidth, 'content'),
      modifier('min-h', a.minHeight, 'auto'),
      modifier('valign', a.vAlign, 'top'),
    ].filter((c): c is string => c !== null);
    return html`<${a.tag}${blockAttrs(definition, a, { class: cls })}><div class="fo-section-inner">${inner}</div></${a.tag}>`;
  },
};
