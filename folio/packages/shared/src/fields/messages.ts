// zod issues to text (PLAN 7.2, 9.5 `zodIssueMessage`). The server's 422 details and the admin's SchemaForm both
// use it, so a field shows the same text before and after a round trip. Keys live in the admin domain, area
// `server` (locales/admin/server/<lang>.json).
import type { z } from 'zod';

/** Every code this package puts in an issue; each is a key `server.validation.<code>`. */
export const VALIDATION_CODES = [
  // zod issues, mapped by issueCode()
  'required',
  'invalid_type',
  'too_small',
  'too_big',
  'too_short',
  'too_long',
  'too_few',
  'too_many',
  'invalid_format',
  'invalid_value',
  'not_multiple_of',
  'unrecognized_keys',
  'invalid',
  // field checks (fields/zod.ts)
  'invalid_email',
  'invalid_phone',
  'invalid_url',
  'invalid_date',
  'invalid_time',
  'invalid_color',
  'invalid_option',
  'duplicate_value',
  'file_too_large',
  // rich text and style attributes (richtext/schema.ts, schema/style.ts)
  'link_not_allowed',
  'mark_not_allowed',
  'invalid_class_name',
  // documents (schema/validate.ts)
  'invalid_version',
  'invalid_block_id',
  'invalid_block_type',
  'duplicate_block_id',
  'too_deep',
  'too_many_blocks',
  'too_large',
  'block_not_allowed',
  'inner_not_allowed',
  'columns_count',
] as const;

export type ValidationCode = (typeof VALIDATION_CODES)[number];

type Vars = Record<string, string | number>;

function num(v: number | bigint): number {
  return typeof v === 'bigint' ? Number(v) : v;
}

/**
 * The code and vars of an issue. Custom issues name their code in `params.code` and pass their other params as
 * vars. too_small and too_big become too_short and too_long for strings and too_few and too_many for arrays; a
 * minimum of 1 on a string or an array is `required`, and so is invalid_type on a missing value. Vars carry
 * `minimum` or `maximum` and `count` (the same number, for plural forms).
 */
export function issueCode(issue: z.core.$ZodIssue): { code: string; vars: Vars } {
  switch (issue.code) {
    case 'custom': {
      const vars: Vars = {};
      let code = 'invalid';
      for (const [k, v] of Object.entries(issue.params ?? {})) {
        if (k === 'code' && typeof v === 'string') code = v;
        else if (typeof v === 'string' || typeof v === 'number') vars[k] = v;
      }
      return { code, vars };
    }
    case 'too_small': {
      const minimum = num(issue.minimum);
      const vars = { minimum, count: minimum };
      if (issue.origin === 'string') return { code: minimum === 1 ? 'required' : 'too_short', vars };
      if (issue.origin === 'array' || issue.origin === 'set') return { code: minimum === 1 ? 'required' : 'too_few', vars };
      return { code: 'too_small', vars };
    }
    case 'too_big': {
      const maximum = num(issue.maximum);
      const vars = { maximum, count: maximum };
      if (issue.origin === 'string') return { code: 'too_long', vars };
      if (issue.origin === 'array' || issue.origin === 'set') return { code: 'too_many', vars };
      return { code: 'too_big', vars };
    }
    case 'invalid_type':
      // zod 4 keeps `input` on an issue only when the parse had `reportInput: true` (the server's parseWith does).
      if ('input' in issue && issue.input === undefined) return { code: 'required', vars: {} };
      return { code: 'invalid_type', vars: { expected: String(issue.expected) } };
    case 'invalid_format':
      return { code: 'invalid_format', vars: { format: String(issue.format) } };
    case 'not_multiple_of':
      return { code: 'not_multiple_of', vars: { divisor: issue.divisor } };
    case 'unrecognized_keys':
      return { code: 'unrecognized_keys', vars: { keys: issue.keys.join(', '), count: issue.keys.length } };
    case 'invalid_value':
    case 'invalid_union':
    case 'invalid_key':
    case 'invalid_element':
      return { code: 'invalid_value', vars: {} };
    default:
      return { code: 'invalid', vars: {} };
  }
}

/** Text for a zod issue, through `t` and the keys `server.validation.<code>` (7.2). */
export function zodIssueMessage(
  issue: z.core.$ZodIssue,
  t: (key: string, vars?: Record<string, string | number>) => string,
): string {
  const { code, vars } = issueCode(issue);
  // i18n-keys: server.validation.required server.validation.invalid_type server.validation.too_small
  // i18n-keys: server.validation.too_big server.validation.too_short server.validation.too_long
  // i18n-keys: server.validation.too_few server.validation.too_many server.validation.invalid_format
  // i18n-keys: server.validation.invalid_value server.validation.not_multiple_of server.validation.unrecognized_keys
  // i18n-keys: server.validation.invalid server.validation.invalid_email server.validation.invalid_phone
  // i18n-keys: server.validation.invalid_url server.validation.invalid_date server.validation.invalid_time
  // i18n-keys: server.validation.invalid_color server.validation.invalid_option server.validation.duplicate_value
  // i18n-keys: server.validation.file_too_large server.validation.link_not_allowed server.validation.mark_not_allowed
  // i18n-keys: server.validation.invalid_class_name server.validation.invalid_version server.validation.invalid_block_id
  // i18n-keys: server.validation.invalid_block_type server.validation.duplicate_block_id server.validation.too_deep
  // i18n-keys: server.validation.too_many_blocks server.validation.too_large server.validation.block_not_allowed
  // i18n-keys: server.validation.inner_not_allowed server.validation.columns_count
  const known = (VALIDATION_CODES as readonly string[]).includes(code) ? code : 'invalid';
  return t(`server.validation.${known}`, vars);
}
