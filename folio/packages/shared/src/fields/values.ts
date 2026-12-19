// Field value helpers (PLAN 9.5): entries of either field form, empty values, defaults, showIf and labels.
import type { FieldDef, FieldSchema } from './types.js';

/** Fields as a record (settings, blocks, meta) or as a list (TextActionDef.fields, D69). */
export type FieldsInput = Readonly<Record<string, FieldSchema>> | readonly FieldDef[];

/** [name, schema] pairs in declaration order. */
export function fieldEntries(fields: FieldsInput): [string, FieldSchema][] {
  if (Array.isArray(fields)) {
    return (fields as readonly FieldDef[]).map((f) => {
      const { name, ...schema } = f;
      return [name, schema as FieldSchema];
    });
  }
  return Object.entries(fields as Readonly<Record<string, FieldSchema>>);
}

/** True when a label or help value is literal text ('=Client name') rather than an i18n key. */
export function isLiteralLabel(label: string): boolean {
  return label.startsWith('=');
}

/** The text to show for a label or help value: literal text after '=', else t(key). */
export function labelText(label: string, t: (key: string) => string): string {
  return isLiteralLabel(label) ? label.slice(1) : t(label);
}

/** True when a value counts as not filled in: undefined, null, '', [] or rich text with no text. */
export function isEmptyValue(value: unknown): boolean {
  if (value === undefined || value === null || value === '') return true;
  if (Array.isArray(value)) {
    if (value.length === 0) return true;
    // Paragraphs: every paragraph empty.
    return value.every(
      (p) =>
        typeof p === 'object' &&
        p !== null &&
        (p as { type?: unknown }).type === 'paragraph' &&
        !((p as { content?: unknown[] }).content?.length ?? 0),
    );
  }
  return false;
}

function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  return JSON.stringify(a) === JSON.stringify(b);
}

/**
 * Whether a field with `showIf` is shown, given the values of its form. `equals`, `in` and `notEmpty` must all
 * hold when several are given; a showIf with none of them shows the field when the other value is truthy.
 */
export function isFieldShown(field: Pick<FieldSchema, 'showIf'>, values: Readonly<Record<string, unknown>>): boolean {
  const s = field.showIf;
  if (s === undefined) return true;
  const other = values[s.field];
  let checked = false;
  if (Object.hasOwn(s, 'equals')) {
    checked = true;
    if (!sameValue(other, s.equals)) return false;
  }
  if (s.in !== undefined) {
    checked = true;
    if (!s.in.some((v) => sameValue(other, v))) return false;
  }
  if (s.notEmpty) {
    checked = true;
    if (isEmptyValue(other) || other === false) return false;
  }
  return checked || Boolean(other);
}

function copy<T>(v: T): T {
  return v === undefined ? v : (JSON.parse(JSON.stringify(v)) as T);
}

/**
 * The value a field has before anyone fills it in: '' for text-like fields and single selects, [] for lists,
 * null for numbers, single ids, datetimes and files, false for booleans, an object of defaults for groups, and
 * `minItems` default items for repeaters. `static` fields have none (undefined).
 */
export function emptyValueOf(field: FieldSchema): unknown {
  switch (field.type) {
    case 'text':
    case 'code':
    case 'email':
    case 'phone':
    case 'url':
    case 'date':
    case 'time':
    case 'color':
    case 'icon':
    case 'secret':
    case 'radio':
      return '';
    case 'textarea':
      return field.lines ? [] : '';
    case 'select':
      return field.multiple ? [] : '';
    case 'richtext':
    case 'checkboxes':
    case 'grid':
      return [];
    case 'media':
    case 'post':
    case 'term':
      return field.multiple ? [] : null;
    case 'number':
    case 'integer':
    case 'datetime':
    case 'user':
    case 'file':
    case 'hidden':
      return null;
    case 'boolean':
      return false;
    case 'group':
      return defaultsOf(field.fields);
    case 'repeater':
      return Array.from({ length: field.minItems ?? 0 }, () => defaultsOf(field.fields));
    case 'static':
      return undefined;
  }
}

/** The default value of each field: its `default` when set, else emptyValueOf. `static` fields are left out. */
export function defaultsOf(fields: FieldsInput): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [name, field] of fieldEntries(fields)) {
    if (field.type === 'static') continue;
    out[name] = field.default !== undefined ? copy(field.default) : emptyValueOf(field);
  }
  return out;
}
