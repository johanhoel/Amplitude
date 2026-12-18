import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  FIELD_TYPES,
  VALIDATION_CODES,
  defaultsOf,
  emptyValueOf,
  fieldEntries,
  fieldToZod,
  fieldsToZod,
  isFieldShown,
  issueCode,
  labelText,
  zodIssueMessage,
  type FieldDef,
  type FieldSchema,
} from '@folio/shared/fields';

const UUID = '6f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b';

function ok(field: FieldSchema, value: unknown): boolean {
  return fieldToZod(field).safeParse(value).success;
}

/** The issue codes, as issueCode() maps them. */
function codes(field: FieldSchema, value: unknown): string[] {
  const r = fieldToZod(field).safeParse(value);
  return r.success ? [] : r.error.issues.map((i) => issueCode(i).code);
}

describe('fieldsToZod: one field of each type', () => {
  it('text with lengths, pattern and formats', () => {
    const f: FieldSchema = { type: 'text', label: '=Name', minLength: 2, maxLength: 5, pattern: '^[a-z]+$' };
    expect(ok(f, 'abc')).toBe(true);
    expect(ok(f, '')).toBe(true);
    expect(codes(f, 'a')).toEqual(['too_short']);
    expect(codes(f, 'abcdef')).toContain('too_long');
    expect(codes(f, 'ABC')).toEqual(['invalid_format']);
    expect(ok(f, 3)).toBe(false);
    const fmt = (format: Extract<FieldSchema, { type: 'text' }>['format'], v: string) =>
      ok({ type: 'text', label: 'x', format }, v);
    expect(fmt('slug', 'my-page')).toBe(true);
    expect(fmt('slug', 'My Page')).toBe(false);
    expect(fmt('css-class', 'one two')).toBe(true);
    expect(fmt('css-class', 'a"b')).toBe(false);
    expect(fmt('path', '/about/team')).toBe(true);
    expect(fmt('path', '//example.com')).toBe(false);
    expect(fmt('host', 'home.example.net')).toBe(true);
    expect(fmt('host', '192.168.1.10')).toBe(true);
    expect(fmt('host', 'bad host')).toBe(false);
    expect(fmt('ip-or-cidr', '192.168.1.0/24')).toBe(true);
    expect(fmt('ip-or-cidr', '192.168.1.300')).toBe(false);
    expect(fmt('regex', '^a+$')).toBe(true);
    expect(fmt('regex', '(')).toBe(false);
  });

  it('textarea as a string or as lines', () => {
    expect(ok({ type: 'textarea', label: 'x', maxLength: 3 }, 'abc')).toBe(true);
    expect(ok({ type: 'textarea', label: 'x', maxLength: 3 }, 'abcd')).toBe(false);
    expect(ok({ type: 'textarea', label: 'x', lines: true }, ['a', 'b'])).toBe(true);
    expect(ok({ type: 'textarea', label: 'x', lines: true }, 'a')).toBe(false);
  });

  it('richtext checks marks and links', () => {
    const f: FieldSchema = { type: 'richtext', label: 'x', kind: 'inline', marks: ['bold'] };
    expect(ok(f, [{ type: 'text', text: 'hi', marks: [{ type: 'bold' }] }])).toBe(true);
    expect(codes(f, [{ type: 'text', text: 'hi', marks: [{ type: 'italic' }] }])).toContain('mark_not_allowed');
    const p: FieldSchema = { type: 'richtext', label: 'x', kind: 'paragraphs' };
    expect(ok(p, [{ type: 'paragraph', content: [{ type: 'text', text: 'a' }] }])).toBe(true);
    expect(
      codes(p, [
        {
          type: 'paragraph',
          content: [{ type: 'text', text: 'a', marks: [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }] }],
        },
      ]),
    ).toContain('link_not_allowed');
  });

  it('code and secret are strings', () => {
    expect(ok({ type: 'code', label: 'x', language: 'css' }, 'a { color: red }')).toBe(true);
    expect(ok({ type: 'secret', label: 'x' }, 'hunter2')).toBe(true);
    expect(ok({ type: 'secret', label: 'x' }, 1)).toBe(false);
  });

  it('number and integer with bounds', () => {
    expect(ok({ type: 'number', label: 'x', min: 0, max: 1 }, 0.5)).toBe(true);
    expect(ok({ type: 'number', label: 'x' }, null)).toBe(true);
    expect(codes({ type: 'number', label: 'x', min: 0 }, -1)).toEqual(['too_small']);
    expect(codes({ type: 'integer', label: 'x', max: 10 }, 11)).toEqual(['too_big']);
    expect(ok({ type: 'integer', label: 'x' }, 1.5)).toBe(false);
    expect(ok({ type: 'number', label: 'x' }, '1')).toBe(false);
  });

  it('boolean, and a required boolean must be true', () => {
    expect(ok({ type: 'boolean', label: 'x' }, false)).toBe(true);
    expect(ok({ type: 'boolean', label: 'x' }, 'yes')).toBe(false);
    expect(codes({ type: 'boolean', label: 'x', required: true }, false)).toEqual(['required']);
    expect(ok({ type: 'boolean', label: 'x', required: true }, true)).toBe(true);
  });

  it('select, radio and checkboxes against options or a source', () => {
    const options = [
      { value: 'a', label: '=A' },
      { value: 'b', label: '=B' },
    ];
    expect(ok({ type: 'select', label: 'x', options }, 'a')).toBe(true);
    expect(ok({ type: 'select', label: 'x', options }, '')).toBe(true);
    expect(codes({ type: 'select', label: 'x', options }, 'c')).toEqual(['invalid_option']);
    expect(ok({ type: 'select', label: 'x', options, multiple: true }, ['a', 'b'])).toBe(true);
    expect(codes({ type: 'select', label: 'x', options, multiple: true }, ['a', 'a'])).toEqual(['duplicate_value']);
    expect(codes({ type: 'radio', label: 'x', options }, 'z')).toEqual(['invalid_option']);
    expect(ok({ type: 'checkboxes', label: 'x', options }, ['b'])).toBe(true);
    expect(codes({ type: 'checkboxes', label: 'x', options }, ['z'])).toEqual(['invalid_option']);
    expect(ok({ type: 'select', label: 'x', options: 'postTypes' }, 'event')).toBe(true);
    expect(ok({ type: 'select', label: 'x', options: { route: '/forms/list' } }, 'x'.repeat(201))).toBe(false);
  });

  it('email and phone', () => {
    expect(ok({ type: 'email', label: 'x' }, 'demo@example.com')).toBe(true);
    expect(ok({ type: 'email', label: 'x' }, ' demo@example.com ')).toBe(true);
    expect(codes({ type: 'email', label: 'x' }, 'demo@example')).toEqual(['invalid_email']);
    expect(ok({ type: 'phone', label: 'x' }, '+46 8 123 45 67')).toBe(true);
    expect(codes({ type: 'phone', label: 'x' }, 'call me')).toEqual(['invalid_phone']);
  });

  it('url kinds', () => {
    expect(ok({ type: 'url', label: 'x' }, 'https://example.com/a')).toBe(true);
    expect(codes({ type: 'url', label: 'x' }, '/about')).toEqual(['invalid_url']);
    expect(codes({ type: 'url', label: 'x' }, 'javascript:alert(1)')).toEqual(['invalid_url']);
    expect(ok({ type: 'url', label: 'x', allowRelative: true }, '/about')).toBe(true);
    expect(ok({ type: 'url', label: 'x', allowRelative: true }, '#top')).toBe(true);
    expect(ok({ type: 'url', label: 'x' }, `folio:post/${UUID}`)).toBe(false);
    expect(ok({ type: 'url', label: 'x', allowInternal: true }, `folio:post/${UUID}`)).toBe(true);
  });

  it('date, datetime and time', () => {
    expect(ok({ type: 'date', label: 'x' }, '2026-02-28')).toBe(true);
    expect(codes({ type: 'date', label: 'x' }, '2026-02-30')).toEqual(['invalid_date']);
    expect(ok({ type: 'time', label: 'x' }, '23:59')).toBe(true);
    expect(codes({ type: 'time', label: 'x' }, '24:00')).toEqual(['invalid_time']);
    expect(ok({ type: 'datetime', label: 'x' }, 1767225600000)).toBe(true);
    expect(ok({ type: 'datetime', label: 'x' }, '2026-01-01')).toBe(false);
  });

  it('color refs', () => {
    expect(ok({ type: 'color', label: 'x' }, 'accent')).toBe(true);
    expect(ok({ type: 'color', label: 'x' }, '#1a2b3c')).toBe(true);
    expect(codes({ type: 'color', label: 'x' }, 'red; background: url(x)')).toEqual(['invalid_color']);
  });

  it('media, term, user and post ids', () => {
    expect(ok({ type: 'media', label: 'x' }, 12)).toBe(true);
    expect(ok({ type: 'media', label: 'x' }, null)).toBe(true);
    expect(ok({ type: 'media', label: 'x' }, 0)).toBe(false);
    expect(ok({ type: 'media', label: 'x', multiple: true }, [1, 2])).toBe(true);
    expect(codes({ type: 'media', label: 'x', multiple: true }, [1, 1])).toEqual(['duplicate_value']);
    expect(ok({ type: 'term', label: 'x', taxonomy: 'category' }, 3)).toBe(true);
    expect(ok({ type: 'user', label: 'x' }, 1.5)).toBe(false);
    expect(ok({ type: 'post', label: 'x' }, UUID)).toBe(true);
    expect(codes({ type: 'post', label: 'x' }, '12')).toEqual(['invalid_format']);
    expect(ok({ type: 'post', label: 'x', multiple: true }, [UUID])).toBe(true);
  });

  it('icon keys', () => {
    expect(ok({ type: 'icon', label: 'x' }, 'pilcrow')).toBe(true);
    expect(codes({ type: 'icon', label: 'x' }, 'not-an-icon')).toEqual(['invalid_option']);
  });

  it('repeater items, counts and nesting', () => {
    const f: FieldSchema = {
      type: 'repeater',
      label: 'x',
      minItems: 1,
      maxItems: 2,
      fields: { title: { type: 'text', label: 'x', required: true } },
    };
    expect(ok(f, [{ title: 'a' }])).toBe(true);
    expect(codes(f, [])).toEqual(['required']);
    expect(codes(f, [{ title: 'a' }, { title: 'b' }, { title: 'c' }])).toEqual(['too_many']);
    expect(codes(f, [{ title: '' }])).toEqual(['required']);
    expect(codes(f, [{ title: 'a', extra: 1 }])).toEqual(['unrecognized_keys']);
    const two: FieldSchema = {
      type: 'repeater',
      label: 'x',
      fields: { inner: { type: 'repeater', label: 'x', fields: { a: { type: 'text', label: 'x' } } } },
    };
    expect(ok(two, [{ inner: [{ a: 'x' }] }])).toBe(true);
    const three: FieldSchema = { type: 'repeater', label: 'x', fields: { deeper: two } };
    expect(() => fieldToZod(three)).toThrow(/at most 2/);
  });

  it('grid sizes and cells', () => {
    const f: FieldSchema = { type: 'grid', label: 'x', maxRows: 2, maxCols: 2, cell: 'text' };
    expect(ok(f, [['a', 'b'], ['c']])).toBe(true);
    expect(codes(f, [['a', 'b', 'c']])).toEqual(['too_many']);
    expect(codes(f, [['a'], ['b'], ['c']])).toEqual(['too_many']);
    const inline: FieldSchema = { type: 'grid', label: 'x', cell: 'inline' };
    expect(ok(inline, [[[{ type: 'text', text: 'a' }]]])).toBe(true);
    expect(ok(inline, [['a']])).toBe(false);
    expect(ok({ type: 'grid', label: 'x', maxRows: 10_000, cell: 'text' }, Array.from({ length: 501 }, () => []))).toBe(
      false,
    );
  });

  it('group objects', () => {
    const f: FieldSchema = {
      type: 'group',
      label: 'x',
      fields: { street: { type: 'text', label: 'x' }, zip: { type: 'text', label: 'x', required: true } },
    };
    expect(ok(f, { street: 'Main', zip: '111 22' })).toBe(true);
    expect(codes(f, { street: 'Main' })).toEqual(['required']);
  });

  it('file uploads', () => {
    const f: FieldSchema = { type: 'file', label: 'x', maxMb: 1 };
    const file = { path: '/tmp/upload-1', originalName: 'a.csv', size: 1000, mime: 'text/csv' };
    expect(ok(f, file)).toBe(true);
    expect(ok(f, null)).toBe(true);
    const big = fieldToZod(f).safeParse({ ...file, size: 2 * 1024 * 1024 });
    expect(big.success).toBe(false);
    if (!big.success) expect(issueCode(big.error.issues[0]!)).toEqual({ code: 'file_too_large', vars: { maximum: 1 } });
    expect(ok(f, { ...file, extra: true })).toBe(false);
  });

  it('hidden accepts anything and static is left out', () => {
    expect(ok({ type: 'hidden', label: 'x' }, { any: ['thing'] })).toBe(true);
    const schema = fieldsToZod({ note: { type: 'static', label: 'x', format: 'text' }, a: { type: 'text', label: 'x' } });
    expect(Object.keys(schema.shape)).toEqual(['a']);
    expect(schema.safeParse({ note: 'x' }).success).toBe(false);
  });

  it('throws on an unknown type', () => {
    expect(() => fieldsToZod({ a: { type: 'nope', label: 'x' } as unknown as FieldSchema })).toThrow(/unknown field type/);
  });

  it('covers every field type', () => {
    expect(FIELD_TYPES).toHaveLength(29);
  });
});

describe('fieldsToZod: objects', () => {
  const fields: Record<string, FieldSchema> = {
    kind: {
      type: 'select',
      label: 'x',
      options: [
        { value: 'link', label: '=Link' },
        { value: 'text', label: '=Text' },
      ],
    },
    href: { type: 'url', label: 'x', required: true, showIf: { field: 'kind', equals: 'link' } },
    title: { type: 'text', label: 'x', required: true },
    count: { type: 'integer', label: 'x' },
  };

  function issues(value: unknown, partial = false): Array<[string, string]> {
    const r = fieldsToZod(fields, { partial }).safeParse(value);
    return r.success ? [] : r.error.issues.map((i) => [i.path.join('.'), issueCode(i).code]);
  }

  it('is strict and needs required keys', () => {
    expect(issues({ title: 'a' })).toEqual([]);
    expect(issues({})).toEqual([['title', 'required']]);
    expect(issues({ title: '' })).toEqual([['title', 'required']]);
    expect(issues({ title: 'a', other: 1 })).toEqual([['', 'unrecognized_keys']]);
    expect(issues({ title: 'a', count: 'x' })).toEqual([['count', 'invalid_type']]);
  });

  it('needs showIf fields only when shown', () => {
    expect(issues({ title: 'a', kind: 'text' })).toEqual([]);
    expect(issues({ title: 'a', kind: 'link' })).toEqual([['href', 'required']]);
    expect(issues({ title: 'a', kind: 'link', href: 'https://example.com' })).toEqual([]);
  });

  it('partial skips missing keys but checks present ones', () => {
    expect(issues({}, true)).toEqual([]);
    expect(issues({ kind: 'link' }, true)).toEqual([]);
    expect(issues({ title: '' }, true)).toEqual([['title', 'required']]);
    expect(issues({ kind: 'link', href: '' }, true)).toEqual([['href', 'required']]);
  });

  it('takes the list form too', () => {
    const list: FieldDef[] = [
      { name: 'b', type: 'text', label: 'x', required: true },
      { name: 'a', type: 'boolean', label: 'x' },
    ];
    expect(fieldEntries(list).map(([n]) => n)).toEqual(['b', 'a']);
    expect(fieldsToZod(list).safeParse({ b: 'x', a: true }).success).toBe(true);
    expect(fieldsToZod(list).safeParse({ a: true }).success).toBe(false);
  });
});

describe('field values', () => {
  it('isFieldShown', () => {
    expect(isFieldShown({}, {})).toBe(true);
    expect(isFieldShown({ showIf: { field: 'a', equals: 'x' } }, { a: 'x' })).toBe(true);
    expect(isFieldShown({ showIf: { field: 'a', equals: 'x' } }, { a: 'y' })).toBe(false);
    expect(isFieldShown({ showIf: { field: 'a', in: ['x', 'y'] } }, { a: 'y' })).toBe(true);
    expect(isFieldShown({ showIf: { field: 'a', notEmpty: true } }, { a: [] })).toBe(false);
    expect(isFieldShown({ showIf: { field: 'a', notEmpty: true } }, { a: ['x'] })).toBe(true);
    expect(isFieldShown({ showIf: { field: 'a' } }, { a: true })).toBe(true);
    expect(isFieldShown({ showIf: { field: 'a' } }, { a: false })).toBe(false);
    expect(isFieldShown({ showIf: { field: 'a', equals: { x: 1 } } }, { a: { x: 1 } })).toBe(true);
  });

  it('emptyValueOf and defaultsOf', () => {
    expect(emptyValueOf({ type: 'text', label: 'x' })).toBe('');
    expect(emptyValueOf({ type: 'textarea', label: 'x', lines: true })).toEqual([]);
    expect(emptyValueOf({ type: 'select', label: 'x', options: 'roles', multiple: true })).toEqual([]);
    expect(emptyValueOf({ type: 'media', label: 'x' })).toBeNull();
    expect(emptyValueOf({ type: 'boolean', label: 'x' })).toBe(false);
    expect(emptyValueOf({ type: 'static', label: 'x', format: 'text' })).toBeUndefined();
    const list = ['a'];
    const defaults = defaultsOf({
      title: { type: 'text', label: 'x', default: 'Hello' },
      tags: { type: 'checkboxes', label: 'x', options: [{ value: 'a', label: '=A' }], default: list },
      items: { type: 'repeater', label: 'x', minItems: 2, fields: { n: { type: 'integer', label: 'x', default: 1 } } },
      box: { type: 'group', label: 'x', fields: { on: { type: 'boolean', label: 'x' } } },
      note: { type: 'static', label: 'x', format: 'text' },
    });
    expect(defaults).toEqual({ title: 'Hello', tags: ['a'], items: [{ n: 1 }, { n: 1 }], box: { on: false } });
    expect(defaults.tags).not.toBe(list);
  });

  it('every empty value passes its own schema when not required', () => {
    const samples: FieldSchema[] = [
      { type: 'text', label: 'x' },
      { type: 'textarea', label: 'x' },
      { type: 'richtext', label: 'x', kind: 'paragraphs' },
      { type: 'code', label: 'x', language: 'html' },
      { type: 'number', label: 'x' },
      { type: 'integer', label: 'x' },
      { type: 'boolean', label: 'x' },
      { type: 'select', label: 'x', options: [{ value: 'a', label: '=A' }] },
      { type: 'radio', label: 'x', options: 'languages' },
      { type: 'checkboxes', label: 'x', options: 'roles' },
      { type: 'email', label: 'x' },
      { type: 'phone', label: 'x' },
      { type: 'url', label: 'x' },
      { type: 'date', label: 'x' },
      { type: 'datetime', label: 'x' },
      { type: 'time', label: 'x' },
      { type: 'color', label: 'x' },
      { type: 'media', label: 'x' },
      { type: 'post', label: 'x' },
      { type: 'term', label: 'x', taxonomy: 'tag' },
      { type: 'user', label: 'x' },
      { type: 'icon', label: 'x' },
      { type: 'secret', label: 'x' },
      { type: 'repeater', label: 'x', fields: {} },
      { type: 'grid', label: 'x', cell: 'text' },
      { type: 'group', label: 'x', fields: {} },
      { type: 'file', label: 'x', maxMb: 1 },
      { type: 'hidden', label: 'x' },
    ];
    const types = new Set(samples.map((s) => s.type));
    expect(FIELD_TYPES.filter((t) => !types.has(t))).toEqual(['static']);
    for (const f of samples) expect([f.type, ok(f, emptyValueOf(f))]).toEqual([f.type, true]);
  });

  it('labelText', () => {
    const t = (k: string) => `t(${k})`;
    expect(labelText('=Client name', t)).toBe('Client name');
    expect(labelText('forms.fields.name', t)).toBe('t(forms.fields.name)');
  });
});

describe('issue messages', () => {
  const t = (key: string, vars?: Record<string, string | number>) => `${key}${vars ? JSON.stringify(vars) : ''}`;
  const first = (field: FieldSchema, value: unknown): z.core.$ZodIssue => {
    const r = fieldToZod(field).safeParse(value);
    if (r.success) throw new Error('expected a failure');
    return r.error.issues[0]!;
  };

  it('maps zod codes to more specific ones', () => {
    expect(zodIssueMessage(first({ type: 'text', label: 'x', maxLength: 2 }, 'abc'), t)).toBe(
      'server.validation.too_long{"maximum":2,"count":2}',
    );
    expect(zodIssueMessage(first({ type: 'repeater', label: 'x', minItems: 2, fields: {} }, [{}]), t)).toBe(
      'server.validation.too_few{"minimum":2,"count":2}',
    );
    expect(zodIssueMessage(first({ type: 'integer', label: 'x', min: 5 }, 1), t)).toBe(
      'server.validation.too_small{"minimum":5,"count":5}',
    );
    expect(zodIssueMessage(first({ type: 'text', label: 'x' }, 1), t)).toBe(
      'server.validation.invalid_type{"expected":"string"}',
    );
    expect(zodIssueMessage(first({ type: 'email', label: 'x' }, 'x'), t)).toBe('server.validation.invalid_email{}');
  });

  it('reads invalid_type on a missing value as required when the parse reports input', () => {
    const schema = z.object({ name: z.string(), count: z.number() });
    const reported = schema.safeParse({ count: 'x' }, { reportInput: true });
    if (reported.success) throw new Error('expected a failure');
    expect(reported.error.issues.map((i) => issueCode(i).code)).toEqual(['required', 'invalid_type']);
    expect(zodIssueMessage(reported.error.issues[0]!, t)).toBe('server.validation.required{}');
    const plain = schema.safeParse({ count: 'x' });
    if (plain.success) throw new Error('expected a failure');
    expect(plain.error.issues.map((i) => issueCode(i).code)).toEqual(['invalid_type', 'invalid_type']);
  });

  it('falls back to invalid for unknown custom codes', () => {
    const issue = { code: 'custom', path: [], message: 'x', input: 1, params: { code: 'made_up' } } as z.core.$ZodIssue;
    expect(issueCode(issue).code).toBe('made_up');
    expect(zodIssueMessage(issue, t)).toBe('server.validation.invalid{}');
  });

  it('lists each code once', () => {
    expect(new Set(VALIDATION_CODES).size).toBe(VALIDATION_CODES.length);
  });
});
