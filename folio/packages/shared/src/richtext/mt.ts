// Segment markers for machine translation (PLAN 4.2, 11.6). inlineToHtml writes a small HTML that translation
// services keep intact; the server's htmlToInline (htmlparser2) reads it back and restores what was kept aside.
import { escapeHtml } from '../render/html.js';
import type { Inline, LinkAttrs, Mark, TokenNode } from './types.js';

/** What inlineToHtml keeps out of the HTML, restored by index. */
export interface InlineKept {
  /** `<a data-m="n">`: the attrs of link n. */
  links: LinkAttrs[];
  /** `<x-t data-i="n"></x-t>`: token n. */
  tokens: TokenNode['attrs'][];
  /** `<x-p data-i="n"></x-p>`: placeholder n, with its braces ('{name}'). */
  placeholders: string[];
}

const TAGS: Array<[Exclude<Mark['type'], 'link'>, string]> = [
  ['code', 'code'],
  ['subscript', 'sub'],
  ['superscript', 'sup'],
  ['strike', 's'],
  ['underline', 'u'],
  ['italic', 'i'],
  ['bold', 'b'],
];

const PLACEHOLDER = /\{[a-zA-Z_][a-zA-Z0-9_]*\}/g;

/**
 * Inline to marker HTML: marks become `<b> <i> <u> <s> <code> <sub> <sup>`, links `<a data-m="n">`, tokens
 * `<x-t data-i="n"></x-t>`, `{name}` placeholders `<x-p data-i="n"></x-p>`, hard breaks `<br>`. Text is escaped.
 */
export function inlineToHtml(inline: Inline): { html: string; kept: InlineKept } {
  const kept: InlineKept = { links: [], tokens: [], placeholders: [] };
  let out = '';
  for (const node of inline) {
    if (node.type === 'hardBreak') {
      out += '<br>';
      continue;
    }
    if (node.type === 'token') {
      out += `<x-t data-i="${kept.tokens.length}"></x-t>`;
      kept.tokens.push(node.attrs);
      continue;
    }
    if (node.type !== 'text') continue;
    let body = '';
    let last = 0;
    for (const m of node.text.matchAll(PLACEHOLDER)) {
      body += escapeHtml(node.text.slice(last, m.index));
      body += `<x-p data-i="${kept.placeholders.length}"></x-p>`;
      kept.placeholders.push(m[0]);
      last = m.index + m[0].length;
    }
    body += escapeHtml(node.text.slice(last));
    const types = new Set((node.marks ?? []).map((m) => m.type));
    for (const [type, tag] of TAGS) if (types.has(type)) body = `<${tag}>${body}</${tag}>`;
    const link = node.marks?.find((m) => m.type === 'link');
    if (link?.type === 'link') {
      body = `<a data-m="${kept.links.length}">${body}</a>`;
      kept.links.push(link.attrs);
    }
    out += body;
  }
  return { html: out, kept };
}
