// Rich text to markup (PLAN 4.2). Text is escaped; marks nest in a fixed order: a > strong > em > u > s >
// sub|sup > code. Links go through safeUrl; tokens render as escaped text from ctx.token.
import { EMPTY, escapeHtml, html, joinHtml, trustedHtml, type SafeHtml } from '../render/html.js';
import type { RenderContext } from '../render/types.js';
import { safeUrl } from '../render/url.js';
import { isListValue, isParagraphsValue } from './text.js';
import {
  LINK_RELS,
  MAX_LIST_DEPTH,
  type Inline,
  type InlineNode,
  type LinkAttrs,
  type ListJSON,
  type Mark,
  type Paragraphs,
  type RichTextValue,
  type TextNode,
} from './types.js';

/** The part of RenderContext rich text needs. Without it, `folio:` links give '#' and tokens give ''. */
export type InlineRenderContext = Partial<Pick<RenderContext, 'resolveLink' | 'token'>>;

// Inner to outer, so wrapping in this order gives strong > em > u > s > sub|sup > code from the outside in.
const WRAP_ORDER: Array<[Exclude<Mark['type'], 'link'>, string]> = [
  ['code', 'code'],
  ['subscript', 'sub'],
  ['superscript', 'sup'],
  ['strike', 's'],
  ['underline', 'u'],
  ['italic', 'em'],
  ['bold', 'strong'],
];

// Stored rich text is checked by zod on save, but api.richtext.render (9.6) and old documents can hand anything
// to these functions, so every field is checked again before it is written.
function isNode(n: unknown): n is InlineNode {
  return typeof n === 'object' && n !== null && typeof (n as { type?: unknown }).type === 'string';
}

function marksOf(node: TextNode): Mark[] {
  return Array.isArray(node.marks) ? node.marks.filter((m): m is Mark => isNode(m as unknown)) : [];
}

function linkOf(node: InlineNode): LinkAttrs | null {
  if (node.type !== 'text') return null;
  const link = marksOf(node).find((m) => m.type === 'link');
  if (link?.type !== 'link' || typeof link.attrs !== 'object' || link.attrs === null) return null;
  return typeof link.attrs.href === 'string' ? link.attrs : { ...link.attrs, href: '' };
}

function relOf(attrs: LinkAttrs): string[] {
  return Array.isArray(attrs.rel) ? LINK_RELS.filter((r) => attrs.rel?.includes(r)) : [];
}

function sameLink(a: LinkAttrs, b: LinkAttrs): boolean {
  return a.href === b.href && (a.target === '_blank') === (b.target === '_blank') && relOf(a).join(' ') === relOf(b).join(' ');
}

function renderText(node: TextNode): string {
  let out = escapeHtml(typeof node.text === 'string' ? node.text : '');
  const types = new Set(marksOf(node).map((m) => m.type));
  for (const [type, tag] of WRAP_ORDER) {
    if (types.has(type)) out = `<${tag}>${out}</${tag}>`;
  }
  return out;
}

function renderNode(node: InlineNode, ctx: InlineRenderContext | undefined): string {
  switch (node.type) {
    case 'text':
      return renderText(node);
    case 'hardBreak':
      return '<br>';
    case 'token': {
      const name = node.attrs?.name;
      if (!ctx?.token || typeof name !== 'string') return '';
      return escapeHtml(String(ctx.token(name, node.attrs.args)));
    }
    default:
      return '';
  }
}

function renderLink(attrs: LinkAttrs, inner: string, ctx: InlineRenderContext | undefined): string {
  const href = safeUrl(attrs.href, ctx?.resolveLink ? { resolveLink: ctx.resolveLink } : null);
  const rel = relOf(attrs);
  if (attrs.target === '_blank') rel.push('noopener');
  return html`<a href="${href}"${attrs.target === '_blank' ? html` target="_blank"` : ''}${
    rel.length > 0 ? html` rel="${rel.join(' ')}"` : ''
  }>${trustedHtml(inner, 'core-template')}</a>`.value;
}

/** Markup of an Inline value. */
export function renderInline(inline: Inline, ctx?: InlineRenderContext): SafeHtml {
  if (!Array.isArray(inline) || inline.length === 0) return EMPTY;
  const nodes = inline.filter(isNode);
  let out = '';
  let i = 0;
  while (i < nodes.length) {
    const node = nodes[i];
    if (node === undefined) break;
    const link = linkOf(node);
    if (link === null) {
      out += renderNode(node, ctx);
      i += 1;
      continue;
    }
    let inner = '';
    while (i < nodes.length) {
      const next = nodes[i];
      if (next === undefined) break;
      const nextLink = linkOf(next);
      if (nextLink === null || !sameLink(link, nextLink)) break;
      inner += renderNode(next, ctx);
      i += 1;
    }
    out += renderLink(link, inner, ctx);
  }
  return trustedHtml(out, 'core-template');
}

/** Markup of a Paragraphs value: one `<p>` each. */
export function renderParagraphs(paragraphs: Paragraphs, ctx?: InlineRenderContext): SafeHtml {
  if (!Array.isArray(paragraphs)) return EMPTY;
  return joinHtml(paragraphs.filter(isParagraph).map((p) => html`<p>${renderInline(p.content ?? [], ctx)}</p>`));
}

function isParagraph(p: unknown): p is { type: 'paragraph'; content?: Inline } {
  return typeof p === 'object' && p !== null && (p as { type?: unknown }).type === 'paragraph';
}

/** Markup of a ListJSON value: `<ul>` or `<ol start>` with nested lists inside their item. */
export function renderList(list: ListJSON, ctx?: InlineRenderContext): SafeHtml {
  return listMarkup(list, ctx, 1);
}

function listMarkup(list: ListJSON, ctx: InlineRenderContext | undefined, depth: number): SafeHtml {
  if (typeof list !== 'object' || list === null || !Array.isArray(list.content) || depth > MAX_LIST_DEPTH) return EMPTY;
  const items = list.content.map((item) => {
    const parts: unknown[] = Array.isArray(item?.content) ? item.content : [];
    const [first, ...nested] = parts;
    const text = isParagraph(first) ? renderInline(first.content ?? [], ctx) : EMPTY;
    const sub = nested.map((n) => listMarkup(n as ListJSON, ctx, depth + 1));
    return html`<li>${text}${sub}</li>`;
  });
  if (list.type !== 'orderedList') return html`<ul>${items}</ul>`;
  const start = list.attrs?.start;
  const startAttr = typeof start === 'number' && Number.isInteger(start) && start !== 1 ? html` start="${start}"` : '';
  return html`<ol${startAttr}>${items}</ol>`;
}

/** Markup of any rich text value (api.richtext.render, 9.6). */
export function renderRichText(value: RichTextValue, ctx?: InlineRenderContext): SafeHtml {
  if (isListValue(value)) return renderList(value, ctx);
  if (isParagraphsValue(value)) return renderParagraphs(value, ctx);
  return renderInline(value as Inline, ctx);
}
