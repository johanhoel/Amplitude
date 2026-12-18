// Rich text to markup (PLAN 4.2). Text is escaped; marks nest in a fixed order: a > strong > em > u > s >
// sub|sup > code. Links go through safeUrl; tokens render as escaped text from ctx.token.
import { EMPTY, escapeHtml, html, joinHtml, trustedHtml, type SafeHtml } from '../render/html.js';
import type { RenderContext } from '../render/types.js';
import { safeUrl } from '../render/url.js';
import { isListValue, isParagraphsValue } from './text.js';
import type { Inline, InlineNode, LinkAttrs, ListJSON, Mark, Paragraphs, RichTextValue, TextNode } from './types.js';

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

function linkOf(node: InlineNode): LinkAttrs | null {
  if (node.type !== 'text') return null;
  const link = node.marks?.find((m) => m.type === 'link');
  return link?.type === 'link' ? link.attrs : null;
}

function sameLink(a: LinkAttrs, b: LinkAttrs): boolean {
  return (
    a.href === b.href &&
    (a.target ?? null) === (b.target ?? null) &&
    (a.rel ?? []).join(' ') === (b.rel ?? []).join(' ')
  );
}

function renderText(node: TextNode): string {
  let out = escapeHtml(node.text);
  const types = new Set((node.marks ?? []).map((m) => m.type));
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
    case 'token':
      return ctx?.token ? escapeHtml(ctx.token(node.attrs.name, node.attrs.args)) : '';
    default:
      return '';
  }
}

function renderLink(attrs: LinkAttrs, inner: string, ctx: InlineRenderContext | undefined): string {
  const href = safeUrl(attrs.href, ctx?.resolveLink ? { resolveLink: ctx.resolveLink } : null);
  const rel: string[] = [...(attrs.rel ?? [])];
  if (attrs.target === '_blank') rel.push('noopener');
  return html`<a href="${href}"${attrs.target === '_blank' ? html` target="_blank"` : ''}${
    rel.length > 0 ? html` rel="${rel.join(' ')}"` : ''
  }>${trustedHtml(inner, 'core-template')}</a>`.value;
}

/** Markup of an Inline value. */
export function renderInline(inline: Inline, ctx?: InlineRenderContext): SafeHtml {
  if (!Array.isArray(inline) || inline.length === 0) return EMPTY;
  let out = '';
  let i = 0;
  while (i < inline.length) {
    const node = inline[i];
    if (node === undefined) break;
    const link = linkOf(node);
    if (link === null) {
      out += renderNode(node, ctx);
      i += 1;
      continue;
    }
    let inner = '';
    while (i < inline.length) {
      const next = inline[i];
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
  return joinHtml(paragraphs.map((p) => html`<p>${renderInline(p.content ?? [], ctx)}</p>`));
}

/** Markup of a ListJSON value: `<ul>` or `<ol start>` with nested lists inside their item. */
export function renderList(list: ListJSON, ctx?: InlineRenderContext): SafeHtml {
  const items = list.content.map((item) => {
    const [first, ...nested] = item.content;
    return html`<li>${renderInline(first.content ?? [], ctx)}${nested.map((n) => renderList(n, ctx))}</li>`;
  });
  if (list.type !== 'orderedList') return html`<ul>${items}</ul>`;
  const start = list.attrs?.start;
  return html`<ol${start !== undefined && start !== 1 ? html` start="${start}"` : ''}>${items}</ol>`;
}

/** Markup of any rich text value (api.richtext.render, 9.6). */
export function renderRichText(value: RichTextValue, ctx?: InlineRenderContext): SafeHtml {
  if (isListValue(value)) return renderList(value, ctx);
  if (isParagraphsValue(value)) return renderParagraphs(value, ctx);
  return renderInline(value as Inline, ctx);
}
