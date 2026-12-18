// TipTap (ProseMirror JSON) to stored rich text and back (PLAN 12.4). fromProseMirror drops every node and mark the
// field does not allow, so the editor can hand it whatever TipTap produced.
import { checkUrl } from '../util/url.js';
import { LIMITS } from '../schema/types.js';
import { TOKEN_NAME_RE } from './schema.js';
import {
  LINK_RELS,
  MARK_TYPES,
  MAX_LIST_DEPTH,
  type Inline,
  type InlineNode,
  type LinkRel,
  type ListItem,
  type ListJSON,
  type Mark,
  type MarkType,
  type Paragraph,
  type Paragraphs,
  type RichTextKind,
  type RichTextValue,
  type TextNode,
  type TokenNode,
} from './types.js';

/** A ProseMirror JSON node as TipTap's getJSON() returns it. */
export interface PmNode {
  type: string;
  attrs?: Record<string, unknown>;
  content?: PmNode[];
  marks?: { type: string; attrs?: Record<string, unknown> }[];
  text?: string;
}

function isNode(v: unknown): v is PmNode {
  return typeof v === 'object' && v !== null && typeof (v as { type?: unknown }).type === 'string';
}

function children(n: PmNode): PmNode[] {
  return Array.isArray(n.content) ? n.content.filter(isNode) : [];
}

function convertMark(m: unknown, allowed: readonly MarkType[]): Mark | null {
  if (!isNode(m)) return null;
  const type = m.type as MarkType;
  if (!(MARK_TYPES as readonly string[]).includes(type) || !allowed.includes(type)) return null;
  if (type !== 'link') return { type };
  const href = typeof m.attrs?.['href'] === 'string' ? m.attrs['href'] : '';
  const checked = checkUrl(href);
  if (checked === null) return null;
  const attrs: { href: string; target?: '_blank' | null; rel?: LinkRel[] } = { href: checked.url };
  if (m.attrs?.['target'] === '_blank') attrs.target = '_blank';
  const relRaw = m.attrs?.['rel'];
  const relList = typeof relRaw === 'string' ? relRaw.split(/\s+/) : Array.isArray(relRaw) ? relRaw : [];
  const rel = LINK_RELS.filter((r) => relList.includes(r));
  if (rel.length > 0) attrs.rel = rel;
  return { type: 'link', attrs };
}

function marksKey(marks: readonly Mark[] | undefined): string {
  return JSON.stringify(marks ?? []);
}

function convertInline(nodes: readonly PmNode[], allowed: readonly MarkType[]): Inline {
  const out: InlineNode[] = [];
  for (const n of nodes) {
    if (n.type === 'text' && typeof n.text === 'string' && n.text !== '') {
      const seen = new Set<string>();
      const marks: Mark[] = [];
      for (const raw of n.marks ?? []) {
        const m = convertMark(raw, allowed);
        if (m !== null && !seen.has(m.type)) {
          seen.add(m.type);
          marks.push(m);
        }
      }
      marks.sort((a, b) => MARK_TYPES.indexOf(a.type) - MARK_TYPES.indexOf(b.type));
      const prev = out[out.length - 1];
      if (prev?.type === 'text' && marksKey(prev.marks) === marksKey(marks) && prev.text.length + n.text.length <= LIMITS.textNode) {
        prev.text += n.text;
        continue;
      }
      for (let start = 0; start < n.text.length; start += LIMITS.textNode) {
        const node: TextNode = { type: 'text', text: n.text.slice(start, start + LIMITS.textNode) };
        if (marks.length > 0) node.marks = marks.map((m) => ({ ...m }));
        out.push(node);
      }
    } else if (n.type === 'hardBreak') {
      out.push({ type: 'hardBreak' });
    } else if (n.type === 'token') {
      const name = n.attrs?.['name'];
      const args = n.attrs?.['args'];
      if (typeof name !== 'string' || !TOKEN_NAME_RE.test(name)) continue;
      const token: TokenNode = { type: 'token', attrs: { name } };
      if (typeof args === 'object' && args !== null && !Array.isArray(args)) {
        const clean: Record<string, string> = {};
        for (const [k, v] of Object.entries(args)) if (typeof v === 'string') clean[k] = v;
        token.attrs.args = clean;
      }
      out.push(token);
    }
  }
  return out;
}

function paragraphOf(n: PmNode, allowed: readonly MarkType[]): Paragraph {
  const content = convertInline(children(n), allowed);
  return content.length > 0 ? { type: 'paragraph', content } : { type: 'paragraph' };
}

function convertList(n: PmNode, allowed: readonly MarkType[], depth: number): ListJSON {
  const list: ListJSON = { type: n.type === 'orderedList' ? 'orderedList' : 'bulletList', content: [] };
  const start = n.attrs?.['start'];
  if (list.type === 'orderedList' && typeof start === 'number' && Number.isInteger(start) && start !== 1 && start >= 0) {
    list.attrs = { start };
  }
  for (const item of children(n)) {
    if (item.type !== 'listItem') continue;
    const parts = children(item);
    const firstPara = parts.find((p) => p.type === 'paragraph');
    const nested =
      depth < MAX_LIST_DEPTH
        ? parts.filter((p) => p.type === 'bulletList' || p.type === 'orderedList').map((p) => convertList(p, allowed, depth + 1))
        : [];
    const entry: ListItem = {
      type: 'listItem',
      content: [firstPara ? paragraphOf(firstPara, allowed) : { type: 'paragraph' }, ...nested],
    };
    list.content.push(entry);
  }
  if (list.content.length === 0) list.content.push({ type: 'listItem', content: [{ type: 'paragraph' }] });
  return list;
}

/** Converts TipTap's JSON to the stored value of a rich text field of `kind`, keeping only `marks`. */
export function fromProseMirror(json: unknown, kind: 'inline', marks?: readonly MarkType[]): Inline;
export function fromProseMirror(json: unknown, kind: 'paragraphs', marks?: readonly MarkType[]): Paragraphs;
export function fromProseMirror(json: unknown, kind: 'list', marks?: readonly MarkType[]): ListJSON;
export function fromProseMirror(json: unknown, kind: RichTextKind, marks?: readonly MarkType[]): RichTextValue;
export function fromProseMirror(json: unknown, kind: RichTextKind, marks: readonly MarkType[] = MARK_TYPES): RichTextValue {
  const doc: PmNode = isNode(json) ? json : { type: 'doc' };
  const top = doc.type === 'doc' ? children(doc) : [doc];
  if (kind === 'list') {
    const list = top.find((n) => n.type === 'bulletList' || n.type === 'orderedList');
    return convertList(list ?? { type: 'bulletList' }, marks, 1);
  }
  const paragraphs = top.filter((n) => n.type === 'paragraph').map((p) => paragraphOf(p, marks));
  if (kind === 'paragraphs') return paragraphs;
  const out: InlineNode[] = [];
  paragraphs.forEach((p, i) => {
    if (i > 0) out.push({ type: 'hardBreak' });
    out.push(...(p.content ?? []));
  });
  return out;
}

function markToPm(m: Mark): { type: string; attrs?: Record<string, unknown> } {
  if (m.type !== 'link') return { type: m.type };
  return {
    type: 'link',
    attrs: { href: m.attrs.href, target: m.attrs.target ?? null, rel: (m.attrs.rel ?? []).join(' ') || null },
  };
}

function inlineToPm(inline: Inline): PmNode[] {
  return inline.map((n): PmNode => {
    if (n.type === 'text') {
      const node: PmNode = { type: 'text', text: n.text };
      if (n.marks && n.marks.length > 0) node.marks = n.marks.map(markToPm);
      return node;
    }
    if (n.type === 'hardBreak') return { type: 'hardBreak' };
    return { type: 'token', attrs: { name: n.attrs.name, args: n.attrs.args ?? null } };
  });
}

function paragraphToPm(p: Paragraph): PmNode {
  const content = inlineToPm(p.content ?? []);
  return content.length > 0 ? { type: 'paragraph', content } : { type: 'paragraph' };
}

function listToPm(list: ListJSON): PmNode {
  const node: PmNode = {
    type: list.type,
    content: list.content.map((item) => {
      const [first, ...nested] = item.content;
      return { type: 'listItem', content: [paragraphToPm(first), ...nested.map(listToPm)] };
    }),
  };
  if (list.attrs?.start !== undefined) node.attrs = { start: list.attrs.start };
  return node;
}

/** The TipTap document for a stored rich text value, for the live editor's setContent. */
export function toProseMirror(value: RichTextValue, kind: RichTextKind): PmNode {
  if (kind === 'list') return { type: 'doc', content: [listToPm(value as ListJSON)] };
  if (kind === 'paragraphs') {
    const paras = (value as Paragraphs).map(paragraphToPm);
    return { type: 'doc', content: paras.length > 0 ? paras : [{ type: 'paragraph' }] };
  }
  return { type: 'doc', content: [paragraphToPm({ type: 'paragraph', content: value as Inline })] };
}
