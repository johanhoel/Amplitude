// Rich text values (PLAN 4.2) as the actions split and merge them. Offsets count like ProseMirror positions
// inside one text block: one per character, one per hard break, one per token.
import type { RichTextField } from '@folio/shared/registry';
import type {
  Inline,
  InlineNode,
  ListItem,
  ListJSON,
  MarkType,
  Paragraph,
  Paragraphs,
  RichTextKind,
  RichTextValue,
} from '@folio/shared/richtext';
import { LIMITS } from '@folio/shared/schema';

export function nodeLength(node: InlineNode): number {
  return node.type === 'text' ? node.text.length : 1;
}

export function inlineLength(inline: Inline | undefined): number {
  let n = 0;
  for (const node of inline ?? []) n += nodeLength(node);
  return n;
}

function sameMarks(a: InlineNode, b: InlineNode): boolean {
  return a.type === 'text' && b.type === 'text' && JSON.stringify(a.marks ?? []) === JSON.stringify(b.marks ?? []);
}

/** Appends nodes, joining neighboring text with the same marks. Never changes its inputs. */
export function concatInline(a: Inline, b: Inline): Inline {
  const out: InlineNode[] = a.map((n) => ({ ...n }) as InlineNode);
  for (const node of b) {
    const last = out[out.length - 1];
    if (
      last !== undefined &&
      last.type === 'text' &&
      node.type === 'text' &&
      sameMarks(last, node) &&
      last.text.length + node.text.length <= LIMITS.textNode
    ) {
      out[out.length - 1] = { ...last, text: last.text + node.text };
    } else {
      out.push({ ...node } as InlineNode);
    }
  }
  return out;
}

/** The part of an inline value between two offsets. Text nodes are cut; hard breaks and tokens stay whole. */
export function sliceInline(inline: Inline, from: number, to = Number.POSITIVE_INFINITY): Inline {
  const out: InlineNode[] = [];
  let pos = 0;
  for (const node of inline) {
    const len = nodeLength(node);
    const start = pos;
    const end = pos + len;
    pos = end;
    if (end <= from || start >= to) continue;
    if (node.type !== 'text') {
      out.push({ ...node } as InlineNode);
      continue;
    }
    const text = node.text.slice(Math.max(0, from - start), Math.min(len, to - start));
    if (text !== '') out.push(node.marks ? { type: 'text', text, marks: node.marks } : { type: 'text', text });
  }
  return out;
}

/** Drops marks a field does not allow (merging a paragraph into a button label keeps bold and italic only). */
export function filterInlineMarks(inline: Inline, allowed: readonly MarkType[] | undefined): Inline {
  if (allowed === undefined) return inline;
  const kept = inline.map((node): InlineNode => {
    if (node.type !== 'text' || node.marks === undefined) return node;
    const marks = node.marks.filter((m) => allowed.includes(m.type));
    return marks.length > 0 ? { ...node, marks } : { type: 'text', text: node.text };
  });
  // Neighbors that differed only by a dropped mark become one text node.
  return concatInline([], kept);
}

export function emptyList(type: ListJSON['type'] = 'bulletList'): ListJSON {
  return { type, content: [{ type: 'listItem', content: [{ type: 'paragraph' }] }] };
}

/** The field kind: from the block definition, else guessed from the value. */
export function fieldKind(field: RichTextField | undefined, value: unknown): RichTextKind {
  if (field !== undefined) return field.kind;
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) return 'list';
  if (Array.isArray(value) && value.length > 0 && (value[0] as { type?: unknown }).type === 'paragraph') return 'paragraphs';
  return 'inline';
}

/** The value of a field, or the empty value of its kind when it is missing or malformed. */
export function fieldValue(kind: 'inline', value: unknown): Inline;
export function fieldValue(kind: 'paragraphs', value: unknown): Paragraphs;
export function fieldValue(kind: 'list', value: unknown): ListJSON;
export function fieldValue(kind: RichTextKind, value: unknown): RichTextValue;
export function fieldValue(kind: RichTextKind, value: unknown): RichTextValue {
  if (kind === 'list') {
    const list = value as ListJSON | undefined;
    return list && typeof list === 'object' && Array.isArray(list.content) && list.content.length > 0 ? list : emptyList();
  }
  if (kind === 'paragraphs') {
    return Array.isArray(value) && value.length > 0 ? (value as Paragraphs) : [{ type: 'paragraph' }];
  }
  return Array.isArray(value) ? (value as Inline) : [];
}

function listEmpty(list: ListJSON): boolean {
  return list.content.every((item) => {
    const [first, ...nested] = item.content;
    return inlineLength(first.content) === 0 && nested.every(listEmpty);
  });
}

/** True when a field holds no text, no hard break and no token. */
export function isEmptyValue(kind: RichTextKind, value: unknown): boolean {
  if (kind === 'list') return listEmpty(fieldValue('list', value));
  if (kind === 'paragraphs') return fieldValue('paragraphs', value).every((p) => inlineLength(p.content) === 0);
  return inlineLength(fieldValue('inline', value)) === 0;
}

/** The first line of a field and what is left after it is taken away (null when nothing is left). */
export function takeFirstLine(kind: RichTextKind, value: unknown): { first: Inline; rest: RichTextValue | null } {
  if (kind === 'inline') return { first: fieldValue('inline', value), rest: null };
  if (kind === 'paragraphs') {
    const [first, ...rest] = fieldValue('paragraphs', value);
    return { first: first?.content ?? [], rest: rest.length > 0 ? rest : null };
  }
  const list = fieldValue('list', value);
  const [firstItem, ...others] = list.content;
  if (firstItem === undefined) return { first: [], rest: null };
  const [para, ...nested] = firstItem.content;
  // Items nested under the first one move up a level, so none of the text is lost.
  const promoted: ListItem[] = nested.flatMap((n) => n.content);
  const items = [...promoted, ...others];
  return { first: para.content ?? [], rest: items.length > 0 ? { ...list, content: items } : null };
}

/** The last paragraph of a list, depth first (the text a caret at the end of the list sits in). */
function lastListParagraph(list: ListJSON): { path: number[] } {
  const path: number[] = [];
  let current: ListJSON = list;
  for (;;) {
    const i = current.content.length - 1;
    path.push(i);
    const item = current.content[i] as ListItem;
    const nested = item.content.slice(1) as ListJSON[];
    const lastNested = nested[nested.length - 1];
    if (lastNested === undefined) return { path };
    path.push(nested.length); // index of that nested list inside the item's content
    current = lastNested;
  }
}

function appendToList(list: ListJSON, extra: Inline): ListJSON {
  const copy = structuredClone(list);
  const { path } = lastListParagraph(copy);
  let current: ListJSON = copy;
  let item: ListItem | undefined;
  for (let i = 0; i < path.length; i += 2) {
    item = current.content[path[i] as number] as ListItem;
    const nestedIndex = path[i + 1];
    if (nestedIndex !== undefined) current = item.content[nestedIndex] as ListJSON;
  }
  if (item !== undefined) {
    const para: Paragraph = item.content[0];
    const joined = concatInline(para.content ?? [], extra);
    item.content[0] = joined.length > 0 ? { type: 'paragraph', content: joined } : { type: 'paragraph' };
  }
  return copy;
}

/** A field with `extra` added at the end of its last line. */
export function appendToField(kind: RichTextKind, value: unknown, extra: Inline): RichTextValue {
  if (kind === 'inline') return concatInline(fieldValue('inline', value), extra);
  if (kind === 'paragraphs') {
    const paras = [...fieldValue('paragraphs', value)];
    const last = paras[paras.length - 1] ?? { type: 'paragraph' };
    const joined = concatInline(last.content ?? [], extra);
    paras[paras.length - 1] = joined.length > 0 ? { type: 'paragraph', content: joined } : { type: 'paragraph' };
    return paras;
  }
  return appendToList(fieldValue('list', value), extra);
}
