// `core/code` (PLAN 4.5): preformatted code, escaped as text. `language` becomes a `language-<name>` class on the
// `<code>` element for themes and highlighters; `wrap` lets long lines wrap.
import { z } from 'zod';
import type { BlockDef } from '../registry/types.js';
import { html } from '../render/html.js';
import { blockAttrs } from '../render/style.js';
import { boolAttr, pickStyle, supportsOf } from './common.js';

/** The block type name. */
export const blockType = 'core/code';

const STYLE = ['spacing', 'anchor', 'className'] as const;

export const codeAttrs = z.strictObject({
  code: z.string().max(100_000).default(''),
  language: z.string().regex(/^[a-z0-9+#-]{0,20}$/).default(''),
  wrap: boolAttr(false),
  ...pickStyle(STYLE),
});

export type CodeAttrs = z.infer<typeof codeAttrs>;

/** The block definition. */
export const definition: BlockDef<CodeAttrs> = {
  type: blockType,
  title: 'blocks.code.title',
  description: 'blocks.code.description',
  category: 'text',
  icon: 'code',
  keywords: ['code', 'preformatted', 'snippet', 'pre'],
  version: 1,
  attrs: codeAttrs,
  defaults: () => codeAttrs.parse({}),
  supports: supportsOf(STYLE),
  translatable: [],
  render(block) {
    const a = block.attrs;
    const lang = /^[a-z0-9+#-]{1,20}$/.test(a.language) ? `language-${a.language}` : null;
    return html`<pre${blockAttrs(definition, a, { class: a.wrap ? ['fo-code-wrap'] : [] })}><code${
      lang ? html` class="${lang}"` : ''
    }>${a.code}</code></pre>`;
  },
};
