// Validation for SchemaForm (PLAN 9.5, 13.11): fieldsToZod checks the values, zodIssueMessage turns each issue into
// text through the admin keys `server.validation.<code>`, the same text the server's 422 gives.
import {
  fieldEntries,
  fieldsToZod,
  labelText,
  zodIssueMessage,
  type FieldSchema,
  type FieldsInput,
  type FieldsToZodOptions,
} from '@folio/shared/fields';
import type { Translate } from '../../app/i18n';
import type { FormError } from '../ErrorSummary';

type Values = Readonly<Record<string, unknown>>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value) && !(value instanceof File);
}

/** The id of a field's control: an ErrorSummary link moves focus there. `path` is 'title' or 'items.0.url'. */
export function schemaFieldId(path: string, idPrefix = 'fo-sf'): string {
  return `${idPrefix}-${path.replace(/[^A-Za-z0-9_-]/g, '-')}`;
}

/**
 * The values the way fieldsToZod checks them: only the form's own keys (load data and other extras are left out),
 * secrets that are already stored (`{set: true}`, 7.4 plugin settings) as filled in, and a chosen File as the metadata
 * the server will see (9.5 `file`), so its size is checked before the upload.
 */
export function valuesForValidation(fields: FieldsInput, values: Values): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [name, field] of fieldEntries(fields)) {
    if (field.type === 'static' || !Object.hasOwn(values, name)) continue;
    let value = values[name];
    if (field.type === 'secret' && typeof value !== 'string') {
      // A stored secret ({set: true}) counts as filled in; its value never comes back to the browser.
      if (typeof value === 'object' && value !== null && (value as { set?: unknown }).set === true) out[name] = 'stored';
      continue;
    }
    if (field.type === 'file' && value instanceof File) {
      value = { path: 'pending', originalName: value.name, size: value.size, mime: value.type || 'application/octet-stream' };
    }
    if (field.type === 'group' && isRecord(value)) value = valuesForValidation(field.fields, value);
    if (field.type === 'repeater' && Array.isArray(value)) {
      const inner = field.fields;
      value = value.map((item: unknown) => (isRecord(item) ? valuesForValidation(inner, item) : item));
    }
    out[name] = value;
  }
  return out;
}

function extensionOk(name: string, accept: readonly string[]): boolean {
  const lower = name.toLowerCase();
  return accept.some((ext) => lower.endsWith(ext.toLowerCase()));
}

/**
 * Error texts by field path for a set of fields and their values, empty when everything is valid. `t` is the admin
 * t(): the messages are admin strings even when the labels come from a plugin's domain.
 */
export function validateFields(
  fields: FieldsInput,
  values: Values,
  t: Translate,
  options: FieldsToZodOptions = {},
): Record<string, string> {
  const errors: Record<string, string> = {};
  const result = fieldsToZod(fields, options).safeParse(valuesForValidation(fields, values));
  if (!result.success) {
    for (const issue of result.error.issues) {
      const path = issue.path.map(String).join('.');
      if (!(path in errors)) errors[path] = zodIssueMessage(issue, t);
    }
  }
  for (const [name, field] of fieldEntries(fields)) {
    const value = values[name];
    if (field.type === 'file' && field.accept && value instanceof File && !extensionOk(value.name, field.accept) && !(name in errors)) {
      errors[name] = t('server.validation.invalid_format');
    }
  }
  return errors;
}

/** The field a path points at ('items.0.url' -> the url field of the items repeater). */
export function fieldAtPath(fields: FieldsInput, path: string): FieldSchema | undefined {
  const parts = path.split('.');
  let list: FieldsInput | undefined = fields;
  let found: FieldSchema | undefined;
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i] ?? '';
    if (!list) return found;
    found = fieldEntries(list).find(([name]) => name === part)?.[1];
    if (!found) return undefined;
    if (found.type === 'group') list = found.fields;
    else if (found.type === 'repeater') {
      list = found.fields;
      if (/^\d+$/.test(parts[i + 1] ?? '')) i++;
    } else list = undefined;
  }
  return found;
}

/** A sort key that puts paths in the order their fields show in the form. */
function orderKey(fields: FieldsInput, path: string): number[] {
  const key: number[] = [];
  let list: FieldsInput | undefined = fields;
  for (const part of path.split('.')) {
    if (/^\d+$/.test(part)) {
      key.push(Number(part));
      continue;
    }
    const entries: [string, FieldSchema][] = list ? fieldEntries(list) : [];
    const index = entries.findIndex(([name]) => name === part);
    key.push(index === -1 ? Number.MAX_SAFE_INTEGER : index);
    const field = entries[index]?.[1];
    list = field && (field.type === 'group' || field.type === 'repeater') ? field.fields : undefined;
  }
  return key;
}

function compareKeys(a: number[], b: number[]): number {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] ?? -1) - (b[i] ?? -1);
    if (d !== 0) return d;
  }
  return 0;
}

/**
 * The entries of an ErrorSummary for SchemaForm errors, in form order: "Label: message", each linked to its control.
 * `labelT` translates the field labels (a plugin's domain), `t` the admin text around them.
 */
export function formErrorsOf(
  fields: FieldsInput,
  errors: Readonly<Record<string, string>>,
  t: Translate,
  options: { idPrefix?: string; labelT?: Translate } = {},
): FormError[] {
  const labelT = options.labelT ?? t;
  return Object.keys(errors)
    .sort((a, b) => compareKeys(orderKey(fields, a), orderKey(fields, b)))
    .map((path) => {
      const field = fieldAtPath(fields, path);
      const message = errors[path] ?? '';
      return {
        fieldId: schemaFieldId(path, options.idPrefix),
        message: field ? t('shell.form.error_item', { field: labelText(field.label, labelT), message }) : message,
      };
    });
}
