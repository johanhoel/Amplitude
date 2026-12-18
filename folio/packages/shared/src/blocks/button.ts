// `core/button` (PLAN 4.5): one link styled as a button, inside `core/buttons`. The root is the `<a>`; a button
// without a link renders the `<a>` without `href`. `newTab` adds `target="_blank"` and `rel="noopener"`.
import { z } from 'zod';
import type { BlockDef } from '../registry/types.js';
import { attrs, html } from '../render/html.js';
import { blockAttrs } from '../render/style.js';
import { safeUrl } from '../render/url.js';
import { renderInline } from '../richtext/render.js';
import { boolAttr, enumAttr, inlineAttr, linkAttr, modifier, pickStyle, supportsOf } from './common.js';

/** The block type name. */
export const blockType = 'core/button';

const STYLE = ['color', 'className'] as const;

export const buttonAttrs = z.strictObject({
  label: inlineAttr(['bold', 'italic']),
  href: linkAttr,
  newTab: boolAttr(false),
  rel: z
    .array(z.enum(['nofollow', 'sponsored']))
    .max(2)
    .refine((a) => new Set(a).size === a.length, { params: { code: 'duplicate_value' } })
    .default(() => []),
  variant: enumAttr(['fill', 'outline', 'link'], 'fill'),
  size: enumAttr(['s', 'm', 'l'], 'm'),
  fullWidth: boolAttr(false),
  ...pickStyle(STYLE),
});

export type ButtonAttrs = z.infer<typeof buttonAttrs>;

/** The block definition. */
export const definition: BlockDef<ButtonAttrs> = {
  type: blockType,
  title: 'blocks.button.title',
  description: 'blocks.button.description',
  category: 'layout',
  icon: 'mouse-pointer-click',
  keywords: ['button', 'link', 'call to action', 'cta'],
  version: 1,
  attrs: buttonAttrs,
  defaults: () => buttonAttrs.parse({}),
  supports: supportsOf(STYLE),
  richText: { label: { kind: 'inline', marks: ['bold', 'italic'], placeholder: 'blocks.button.placeholder' } },
  translatable: ['label'],
  allowedParents: ['core/buttons'],
  render(block, ctx) {
    const a = block.attrs;
    const cls = [`fo-button-${a.variant}`, modifier('button', a.size, 'm'), a.fullWidth ? 'fo-button-full' : null].filter(
      (c): c is string => c !== null,
    );
    const href = a.href === '' ? null : safeUrl(a.href, ctx);
    const rel = [a.newTab && href !== null ? 'noopener' : null, ...(href === null ? [] : a.rel)].filter(Boolean).join(' ');
    const link = attrs({ href, target: a.newTab && href !== null ? '_blank' : null, rel: rel === '' ? null : rel });
    return html`<a${blockAttrs(definition, a, { class: cls })}${link}>${renderInline(a.label, ctx)}</a>`;
  },
};
