// fieldsToZod (PLAN 9.5): one validator for the admin's SchemaForm and the server. Every key is optional in the
// object shape; an object check adds `required` issues for missing or empty required fields that are shown.
// Custom issues carry `params.code`, the key under `server.validation.` that zodIssueMessage looks up.
import { z } from 'zod';
import { ICON_KEYS } from '../icons/index.js';
import { inlineSchema, richTextSchema } from '../richtext/schema.js';
import { isClassList, isColorRef } from '../schema/style.js';
import { isIsoDate, isIsoTime } from '../util/dates.js';
import { isIp, isIpOrCidr } from '../util/net.js';
import { checkUrl, type UrlKind } from '../util/url.js';
import { isUuid } from '../util/uuid.js';
import { FIELD_LIMITS, FIELD_TYPES, type FieldSchema, type Option, type OptionSource, type TextFormat } from './types.js';
import { fieldEntries, isEmptyValue, isFieldShown, type FieldsInput } from './values.js';

export interface FieldsToZodOptions {
  /** PATCH semantics: a missing key is never `required`; a key that is present is checked in full. */
  partial?: boolean;
}

/** Same rule as the forms plugin (plugins.md): something, an @, something, a dot, something. */
export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const PHONE_RE = /^\+?[0-9][0-9 ().\-/]{2,31}$/;
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const PATH_RE = /^\/(?![/\\])\S*$/;
const HOST_RE = /^(?=.{1,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/i;

type Check = (v: string) => boolean;

function custom(code: string, vars: Record<string, string | number> = {}): { params: Record<string, string | number> } {
  return { params: { code, ...vars } };
}

/** A string check that lets '' through (emptiness is the `required` check's business). */
function str(checks: Array<[Check, string, Record<string, string | number>?]>, base: z.ZodString = z.string()): z.ZodType<string> {
  let s: z.ZodType<string> = base;
  for (const [check, code, vars] of checks) s = s.refine((v) => v === '' || check(v), custom(code, vars));
  return s;
}

function formatCheck(format: TextFormat): [Check, string] {
  switch (format) {
    case 'slug':
      return [(v) => SLUG_RE.test(v), 'invalid_format'];
    case 'css-class':
      return [isClassList, 'invalid_format'];
    case 'path':
      return [(v) => PATH_RE.test(v) && v.length <= 2048, 'invalid_format'];
    case 'host':
      return [(v) => HOST_RE.test(v) || isIp(v), 'invalid_format'];
    case 'ip-or-cidr':
      return [isIpOrCidr, 'invalid_format'];
    case 'regex':
      return [
        (v) => {
          try {
            new RegExp(v);
            return true;
          } catch {
            return false;
          }
        },
        'invalid_format',
      ];
  }
}

function optionValues(options: Option[] | OptionSource): string[] | null {
  return Array.isArray(options) ? options.map((o) => o.value) : null;
}

function choice(options: Option[] | OptionSource, multiple: boolean): z.ZodType<string | string[]> {
  const values = optionValues(options);
  const one =
    values === null
      ? z.string().max(FIELD_LIMITS.optionValueLength)
      : z.string().refine((v) => values.includes(v), custom('invalid_option'));
  if (!multiple) {
    return values === null ? one : z.string().refine((v) => v === '' || values.includes(v), custom('invalid_option'));
  }
  return z.array(one).refine((a) => new Set(a).size === a.length, custom('duplicate_value'));
}

function urlKinds(field: Extract<FieldSchema, { type: 'url' }>): UrlKind[] {
  const kinds: UrlKind[] = ['http'];
  if (field.allowRelative) kinds.push('path', 'fragment');
  if (field.allowInternal) kinds.push('internal');
  return kinds;
}

function ids(multiple: boolean | undefined): z.ZodType<number | number[] | null> {
  const id = z.number().int().positive();
  return multiple ? z.array(id).refine((a) => new Set(a).size === a.length, custom('duplicate_value')) : id.nullable();
}

/** The schema of one field's value, without the `required` rule. `depth` counts repeater levels. */
function valueSchema(field: FieldSchema, depth: number): z.ZodType {
  switch (field.type) {
    case 'text': {
      const checks: Array<[Check, string, Record<string, string | number>?]> = [];
      if (field.minLength !== undefined) {
        const min = field.minLength;
        checks.push([(v) => v.length >= min, 'too_short', { minimum: min, count: min }]);
      }
      if (field.pattern !== undefined) {
        const re = new RegExp(field.pattern);
        checks.push([(v) => re.test(v), 'invalid_format']);
      }
      if (field.format !== undefined) checks.push(formatCheck(field.format));
      return str(checks, field.maxLength !== undefined ? z.string().max(field.maxLength) : z.string());
    }
    case 'textarea': {
      const s = field.maxLength !== undefined ? z.string().max(field.maxLength) : z.string();
      return field.lines ? z.array(s) : s;
    }
    case 'richtext':
      return richTextSchema(field.kind, field.marks ? { marks: field.marks } : {});
    case 'code':
      return z.string();
    case 'number':
    case 'integer': {
      let n = field.type === 'integer' ? z.number().int() : z.number();
      if (field.min !== undefined) n = n.min(field.min);
      if (field.max !== undefined) n = n.max(field.max);
      return n.nullable();
    }
    case 'boolean':
      return z.boolean();
    case 'select':
      return choice(field.options, field.multiple === true);
    case 'radio':
      return choice(field.options, false);
    case 'checkboxes':
      return choice(field.options, true);
    case 'email':
      return str([[(v) => EMAIL_RE.test(v), 'invalid_email']], z.string().trim().max(254));
    case 'phone':
      return str([[(v) => PHONE_RE.test(v), 'invalid_phone']], z.string().trim().max(32));
    case 'url': {
      const kinds = urlKinds(field);
      return str(
        [
          [
            (v) => {
              const c = checkUrl(v);
              return c !== null && kinds.includes(c.kind);
            },
            'invalid_url',
          ],
        ],
        z.string().trim().max(2048),
      );
    }
    case 'date':
      return str([[isIsoDate, 'invalid_date']]);
    case 'time':
      return str([[isIsoTime, 'invalid_time']]);
    case 'datetime':
      return z.number().int().nullable();
    case 'color':
      return str([[isColorRef, 'invalid_color']]);
    case 'media':
    case 'term':
      return ids(field.multiple);
    case 'post': {
      const group = z.string().refine(isUuid, custom('invalid_format'));
      return field.multiple
        ? z.array(group).refine((a) => new Set(a).size === a.length, custom('duplicate_value'))
        : group.nullable();
    }
    case 'user':
      return ids(false);
    case 'icon':
      return str([[(v) => (ICON_KEYS as readonly string[]).includes(v), 'invalid_option']]);
    case 'secret':
      return z.string();
    case 'repeater': {
      if (depth >= FIELD_LIMITS.repeaterDepth) {
        throw new Error(`fieldsToZod(): repeaters nest at most ${FIELD_LIMITS.repeaterDepth} levels`);
      }
      let a = z.array(objectSchema(field.fields, depth + 1, {}));
      if (field.minItems !== undefined) a = a.min(field.minItems);
      if (field.maxItems !== undefined) a = a.max(field.maxItems);
      return a;
    }
    case 'grid': {
      const rows = Math.min(field.maxRows ?? FIELD_LIMITS.gridRows, FIELD_LIMITS.gridRows);
      const cols = Math.min(field.maxCols ?? FIELD_LIMITS.gridCols, FIELD_LIMITS.gridCols);
      const cell = field.cell === 'inline' ? inlineSchema() : z.string();
      return z.array(z.array(cell).max(cols)).max(rows);
    }
    case 'group':
      return objectSchema(field.fields, depth, {});
    case 'file': {
      const maxBytes = Math.min(field.maxMb, FIELD_LIMITS.fileMb) * 1024 * 1024;
      return z
        .strictObject({
          path: z.string().min(1),
          originalName: z.string(),
          size: z.number().int().nonnegative(),
          mime: z.string(),
        })
        .refine((f) => f.size <= maxBytes, custom('file_too_large', { maximum: Math.min(field.maxMb, FIELD_LIMITS.fileMb) }))
        .nullable();
    }
    case 'hidden':
      return z.unknown();
    case 'static':
      return z.never();
    default: {
      const type = (field as { type?: unknown }).type;
      throw new Error(`fieldsToZod(): unknown field type ${String(type)}; known: ${FIELD_TYPES.join(', ')}`);
    }
  }
}

/** True when the value fails `required`: empty, or false for a boolean (a required checkbox must be ticked). */
function failsRequired(field: FieldSchema, value: unknown): boolean {
  return field.type === 'boolean' ? value !== true : isEmptyValue(value);
}

function objectSchema(fields: FieldsInput, depth: number, opts: FieldsToZodOptions): z.ZodObject<Record<string, z.ZodType>> {
  const entries = fieldEntries(fields).filter(([, f]) => f.type !== 'static');
  const shape: Record<string, z.ZodType> = {};
  for (const [name, field] of entries) {
    let s = valueSchema(field, depth);
    // Required fields that are always shown check emptiness on the value itself, so the issue sits on the field.
    if (field.required && field.showIf === undefined) {
      s = s.refine((v) => !failsRequired(field, v), custom('required'));
    }
    shape[name] = s.optional();
  }
  return z.strictObject(shape).superRefine(
    (value, ctx) => {
      const values = value as Record<string, unknown>;
      for (const [name, field] of entries) {
        if (!field.required) continue;
        const present = Object.hasOwn(values, name) && values[name] !== undefined;
        if (field.showIf === undefined) {
          if (!present && !opts.partial) ctx.addIssue({ code: 'custom', path: [name], message: 'required', ...custom('required') });
          continue;
        }
        if (!isFieldShown(field, values)) continue;
        if (!present && opts.partial) continue;
        if (failsRequired(field, values[name])) {
          ctx.addIssue({ code: 'custom', path: [name], message: 'required', ...custom('required') });
        }
      }
    },
    { when: (payload) => typeof payload.value === 'object' && payload.value !== null && !Array.isArray(payload.value) },
  );
}

/**
 * The zod schema of a set of fields (PLAN 9.5): a strict object (unknown keys fail) whose values follow each field's
 * type. Select, radio and checkboxes values are checked against `Option[]` lists; with an OptionSource only the
 * shape (strings of at most 200 characters). Not required fields accept their empty value ('' or [] or null).
 * Throws for a repeater nested past two levels or an unknown field type.
 */
export function fieldsToZod(
  fields: FieldsInput,
  opts: FieldsToZodOptions = {},
): z.ZodObject<Record<string, z.ZodType>> {
  return objectSchema(fields, 0, opts);
}

/** The zod schema of one field's value, `required` included. */
export function fieldToZod(field: FieldSchema): z.ZodType {
  const s = valueSchema(field, 0);
  return field.required ? s.refine((v) => !failsRequired(field, v), custom('required')) : s;
}
