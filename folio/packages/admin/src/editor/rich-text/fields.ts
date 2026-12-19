// A rich text field as the live editor and StaticInline see it (PLAN 4.2, 12.4): its kind, marks and placeholder
// from `def.richText`, its value in the block's attributes, and the TipTap document for that value. A field is a
// top-level attribute ('text', 'body') or a path into one ('rows.0.1' for a table cell, matched by 'rows.*.*').
import type { BlockDef, RichTextField } from '@folio/shared/registry';
import {
  MARK_TYPES,
  fromProseMirror,
  toProseMirror,
  type Inline,
  type ListJSON,
  type MarkType,
  type Paragraphs,
  type PmNode,
  type RichTextKind,
  type RichTextValue,
} from '@folio/shared/richtext';
import { fieldKind, fieldValue } from '../store/text';

export interface FieldInfo {
  kind: RichTextKind;
  marks: readonly MarkType[];
  /** i18n key, or '' when the definition has none. */
  placeholder: string;
}

/** Elements a RichText may render as. Anything else falls back to a `<div>`. */
export const RICH_TEXT_TAGS = new Set([
  'p',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'div',
  'span',
  'ul',
  'ol',
  'figcaption',
  'cite',
  'blockquote',
  'td',
  'th',
  'caption',
  'a',
  'strong',
  'em',
  'small',
  'label',
  'dt',
  'dd',
  'li',
  'summary',
]);

export function richTextTag(tag: string, kind: RichTextKind): string {
  if (kind === 'list') return tag === 'ol' ? 'ol' : 'ul';
  return RICH_TEXT_TAGS.has(tag) ? tag : 'div';
}

function matches(pattern: string, attr: string): boolean {
  const p = pattern.split('.');
  const a = attr.split('.');
  return p.length === a.length && p.every((seg, i) => seg === '*' || seg === a[i]);
}

/** The definition's field for an attribute or attribute path. */
export function fieldDef(def: BlockDef | undefined, attr: string): RichTextField | undefined {
  const fields = def?.richText;
  if (fields === undefined) return undefined;
  if (Object.hasOwn(fields, attr)) return fields[attr];
  for (const [pattern, field] of Object.entries(fields)) if (matches(pattern, attr)) return field;
  return undefined;
}

/** The value at an attribute path, or undefined. */
export function valueAt(attrs: Readonly<Record<string, unknown>>, attr: string): unknown {
  let current: unknown = attrs;
  for (const seg of attr.split('.')) {
    if (Array.isArray(current)) current = /^(0|[1-9][0-9]*)$/.test(seg) ? current[Number(seg)] : undefined;
    else if (typeof current === 'object' && current !== null && Object.hasOwn(current, seg)) current = (current as Record<string, unknown>)[seg];
    else return undefined;
  }
  return current;
}

/**
 * The updateAttrs patch that writes `value` at an attribute path: the top-level attribute, copied along the path.
 * Returns null when a segment of the path is missing.
 */
export function patchFor(attrs: Readonly<Record<string, unknown>>, attr: string, value: unknown): Record<string, unknown> | null {
  const [head, ...rest] = attr.split('.') as [string, ...string[]];
  if (rest.length === 0) return { [head]: value };
  const write = (target: unknown, path: string[]): unknown => {
    const [seg, ...more] = path as [string, ...string[]];
    if (Array.isArray(target)) {
      if (!/^(0|[1-9][0-9]*)$/.test(seg) || Number(seg) >= target.length) throw new Error('missing');
      const copy = [...target];
      copy[Number(seg)] = more.length === 0 ? value : write(copy[Number(seg)], more);
      return copy;
    }
    if (typeof target === 'object' && target !== null && Object.hasOwn(target, seg)) {
      const copy = { ...(target as Record<string, unknown>) };
      copy[seg] = more.length === 0 ? value : write(copy[seg], more);
      return copy;
    }
    throw new Error('missing');
  };
  try {
    return { [head]: write(attrs[head], rest) };
  } catch {
    return null;
  }
}

/** Kind, marks and placeholder of a field; a field the definition does not declare is guessed from its value. */
export function fieldInfo(def: BlockDef | undefined, attr: string, value: unknown): FieldInfo {
  const field = fieldDef(def, attr);
  return {
    kind: fieldKind(field, value),
    marks: field?.marks ?? MARK_TYPES,
    placeholder: field?.placeholder ?? '',
  };
}

/** The editor document of a list field: the doc is the list, so the field's `<ul>` or `<ol>` is the editor root. */
export interface ListDocAttrs {
  listType: ListJSON['type'];
  start: number;
}

/** The TipTap document for a stored value. */
export function valueToDoc(kind: RichTextKind, value: unknown): PmNode {
  if (kind === 'list') {
    const list = fieldValue('list', value);
    const wrapped = toProseMirror(list, 'list');
    const listNode = wrapped.content?.[0];
    return {
      type: 'doc',
      attrs: { listType: list.type, start: list.attrs?.start ?? 1 },
      content: listNode?.content ?? [],
    };
  }
  return toProseMirror(fieldValue(kind, value), kind);
}

/** The stored value for the editor's JSON, keeping only the field's marks. */
export function docToValue(json: PmNode, kind: 'inline', marks: readonly MarkType[]): Inline;
export function docToValue(json: PmNode, kind: 'paragraphs', marks: readonly MarkType[]): Paragraphs;
export function docToValue(json: PmNode, kind: 'list', marks: readonly MarkType[]): ListJSON;
export function docToValue(json: PmNode, kind: RichTextKind, marks: readonly MarkType[]): RichTextValue;
export function docToValue(json: PmNode, kind: RichTextKind, marks: readonly MarkType[]): RichTextValue {
  if (kind === 'list') {
    const listType = json.attrs?.['listType'] === 'orderedList' ? 'orderedList' : 'bulletList';
    const start = json.attrs?.['start'];
    const listNode: PmNode = { type: listType, content: json.content ?? [] };
    if (typeof start === 'number') listNode.attrs = { start };
    return fromProseMirror({ type: 'doc', content: [listNode] }, 'list', marks);
  }
  return fromProseMirror(json, kind, marks);
}

/** Stable comparison of two stored values. */
export function sameValue(a: unknown, b: unknown): boolean {
  return a === b || JSON.stringify(a) === JSON.stringify(b);
}
