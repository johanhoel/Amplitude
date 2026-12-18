// `core/html` (PLAN 4.5, 4.8 rule 5): the one block that writes stored markup. A trusted block (saved by a user
// with unfiltered_html; the server sets `trusted`) is written as is, and the CSP hash of each inline script goes
// into ctx.scriptHashes. An untrusted block is sanitized again on every render with the `post` policy, through
// the sanitizer the server registers with setHtmlSanitizer (sanitize-html is a server dependency, 3.4); without
// one it renders nothing, so markup that was not checked never reaches a page.
import { z } from 'zod';
import type { BlockDef } from '../registry/types.js';
import { EMPTY, html, trustedHtml } from '../render/html.js';
import { blockAttrs } from '../render/style.js';
import { cspHash } from '../util/hash.js';
import { boolAttr, pickStyle, supportsOf } from './common.js';

/** The block type name. */
export const blockType = 'core/html';

const STYLE = ['className'] as const;

export const htmlAttrs = z.strictObject({
  html: z.string().max(200_000).default(''),
  trusted: boolAttr(false),
  ...pickStyle(STYLE),
});

export type HtmlAttrs = z.infer<typeof htmlAttrs>;

let sanitizer: ((markup: string) => string) | null = null;

/**
 * Registers the `post` sanitize policy (server/src/security/sanitize.ts) for untrusted html blocks. The server
 * calls it once at start: `setHtmlSanitizer((h) => sanitize(h, 'post'))`. null removes it.
 */
export function setHtmlSanitizer(fn: ((markup: string) => string) | null): void {
  sanitizer = fn;
}

/** The `'sha256-...'` CSP sources of the inline scripts (no `src`) in trusted markup. */
export function inlineScriptHashes(markup: string): string[] {
  const out: string[] = [];
  for (const m of markup.matchAll(/<script\b((?:[^>"']|"[^"]*"|'[^']*')*)>([\s\S]*?)<\/script\s*>/gi)) {
    if (/\ssrc\s*=/i.test(m[1] ?? '')) continue;
    out.push(`'${cspHash(m[2] ?? '')}'`);
  }
  return out;
}

/** The block definition. */
export const definition: BlockDef<HtmlAttrs> = {
  type: blockType,
  title: 'blocks.html.title',
  description: 'blocks.html.description',
  category: 'advanced',
  icon: 'code-xml',
  keywords: ['html', 'custom', 'markup', 'embed code'],
  version: 1,
  attrs: htmlAttrs,
  defaults: () => htmlAttrs.parse({}),
  supports: supportsOf(STYLE),
  translatable: [],
  render(block, ctx) {
    const a = block.attrs;
    if (a.html.trim() === '') return EMPTY;
    if (a.trusted) {
      for (const h of inlineScriptHashes(a.html)) ctx.scriptHashes.add(h);
      return html`<div${blockAttrs(definition, a)}>${trustedHtml(a.html, 'trusted-html-block')}</div>`;
    }
    if (sanitizer === null) return EMPTY;
    const clean = sanitizer(a.html);
    return clean.trim() === '' ? EMPTY : html`<div${blockAttrs(definition, a)}>${trustedHtml(clean, 'sanitized')}</div>`;
  },
};
