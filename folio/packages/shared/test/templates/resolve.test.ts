import { describe, expect, it } from 'vitest';
import { resolveTemplate, type ResolveTemplateOptions, type TemplateBlock } from '@folio/shared/templates';
import { BLOCK_ID_RE } from '@folio/shared/schema';
import { sha256HexSync } from '@folio/shared/util';
import { resolveDateMarker } from '../../src/templates/resolve.js';

const sv: Record<string, string> = {
  'part.header.cta': 'Kontakta oss',
  'hero.title': 'Välkommen {name}',
  'art.dunes': 'Sanddyner i kvällsljus',
};

function options(over: Partial<ResolveTemplateOptions> = {}): ResolveTemplateOptions {
  return {
    lang: 'sv',
    domain: 'theme.base',
    mode: 'insert',
    t: (key, vars) => (sv[key] ?? key).replace(/\{(\w+)\}/g, (_m, name: string) => String(vars?.[name] ?? `{${name}}`)),
    isRegistered: (type) => type.startsWith('core/'),
    media: async (name) => (name === 'dunes' ? 42 : 0),
    timeZone: 'Europe/Stockholm',
    ...over,
  };
}

const header: TemplateBlock[] = [
  {
    type: 'core/section',
    attrs: { innerWidth: 'wide', className: 'site-header' },
    inner: [
      {
        type: 'core/group',
        attrs: { layout: 'row' },
        inner: [
          { type: 'core/site-title' },
          {
            type: 'core/buttons',
            inner: [{ type: 'core/button', attrs: { label: [{ $t: 'part.header.cta' }], href: { $link: 'page:contact' } } }],
          },
        ],
      },
    ],
  },
];

function ids(blocks: readonly { id: string; inner?: readonly unknown[] }[]): string[] {
  const out: string[] = [];
  for (const b of blocks) {
    out.push(b.id);
    if (b.inner) out.push(...ids(b.inner as { id: string; inner?: unknown[] }[]));
  }
  return out;
}

describe('resolveTemplate', () => {
  it('gives every block a new random id in insert mode', async () => {
    const a = await resolveTemplate(header, options());
    const b = await resolveTemplate(header, options());
    const first = ids(a);
    expect(first).toHaveLength(5);
    for (const id of first) expect(id).toMatch(BLOCK_ID_RE);
    expect(new Set(first).size).toBe(5);
    expect(ids(b).some((id) => first.includes(id))).toBe(false);
  });

  it('gives the same ids on every render in part-default mode, from the theme, area and tree path', async () => {
    const opts = options({ mode: 'part-default', part: { theme: 'base', area: 'header' } });
    const a = await resolveTemplate(header, opts);
    const b = await resolveTemplate(header, opts);
    expect(ids(a)).toEqual(ids(b));
    expect(a[0]?.id).toBe(`b_${sha256HexSync('base/header/0').slice(0, 10)}`);
    expect(a[0]?.inner?.[0]?.inner?.[1]?.inner?.[0]?.id).toBe(`b_${sha256HexSync('base/header/0.0.1.0').slice(0, 10)}`);
    for (const id of ids(a)) expect(id).toMatch(BLOCK_ID_RE);
    const footer = await resolveTemplate(header, { ...opts, part: { theme: 'base', area: 'footer' } });
    expect(ids(footer).some((id) => ids(a).includes(id))).toBe(false);
  });

  it('refuses part-default mode without the part', async () => {
    await expect(resolveTemplate(header, options({ mode: 'part-default' }))).rejects.toThrow('opts.part');
  });

  it('resolves $t in the target language: a string as a property, a text node in an array', async () => {
    const [block] = await resolveTemplate(
      [
        {
          type: 'core/image',
          attrs: {
            alt: { $t: 'art.dunes' },
            mediaId: { $media: 'art:dunes' },
            caption: [{ $t: 'hero.title', vars: { name: 'Ada' } }, { type: 'hardBreak' }, { type: 'text', text: { $t: 'part.header.cta' }, marks: [{ type: 'bold' }] }],
          },
        },
      ],
      options(),
    );
    expect(block?.attrs).toEqual({
      alt: 'Sanddyner i kvällsljus',
      mediaId: 42,
      caption: [
        { type: 'text', text: 'Välkommen Ada' },
        { type: 'hardBreak' },
        { type: 'text', text: 'Kontakta oss', marks: [{ type: 'bold' }] },
      ],
    });
  });

  it('resolves $t inside table cells, list items and quote paragraphs as text nodes', async () => {
    const [table, list] = await resolveTemplate(
      [
        { type: 'core/table', attrs: { rows: [[[{ $t: 'part.header.cta' }], [{ type: 'text', text: '09:00' }]]] } },
        {
          type: 'core/list',
          attrs: { items: { type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ $t: 'art.dunes' }] }] }] } },
        },
      ],
      options(),
    );
    expect(table?.attrs['rows']).toEqual([[[{ type: 'text', text: 'Kontakta oss' }], [{ type: 'text', text: '09:00' }]]]);
    expect(list?.attrs['items']).toEqual({
      type: 'bulletList',
      content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Sanddyner i kvällsljus' }] }] }],
    });
  });

  it('drops a text node whose translation is empty', async () => {
    const [block] = await resolveTemplate(
      [{ type: 'core/paragraph', attrs: { text: [{ $t: 'empty' }, { type: 'text', text: '©' }] } }],
      options({ t: (key) => (key === 'empty' ? '' : key) }),
    );
    expect(block?.attrs['text']).toEqual([{ type: 'text', text: '©' }]);
  });

  it('resolves $link: home is / and any other key # without a link callback, the callback in starters', async () => {
    const blocks: TemplateBlock[] = [
      { type: 'core/button', attrs: { href: { $link: 'page:home' } } },
      { type: 'core/button', attrs: { href: { $link: 'page:contact' } } },
    ];
    const plain = await resolveTemplate(blocks, options());
    expect(plain.map((b) => b.attrs['href'])).toEqual(['/', '#']);
    const starter = await resolveTemplate(blocks, options({ link: (key) => `folio:post/${key}-group` }));
    expect(starter.map((b) => b.attrs['href'])).toEqual(['folio:post/home-group', 'folio:post/contact-group']);
  });

  it('uses $fallback when the type is not registered and drops it when it is', async () => {
    const blocks: TemplateBlock[] = [
      {
        type: 'extra-blocks/countdown',
        attrs: { target: { $date: { days: 1, time: '09:00' } } },
        $fallback: [{ type: 'core/paragraph', attrs: { text: [{ $t: 'part.header.cta' }] } }],
      },
      { type: 'forms/form', $fallback: [] },
      { type: 'core/heading', attrs: { level: 2 }, $fallback: [{ type: 'core/paragraph' }] },
      { type: 'other/unknown', attrs: { x: 1 } },
    ];
    const off = await resolveTemplate(blocks, options());
    expect(off.map((b) => b.type)).toEqual(['core/paragraph', 'core/heading', 'other/unknown']);
    expect(off[0]?.attrs['text']).toEqual([{ type: 'text', text: 'Kontakta oss' }]);
    expect(off[1]).not.toHaveProperty('$fallback');
    const on = await resolveTemplate(blocks, options({ isRegistered: () => true }));
    expect(on.map((b) => b.type)).toEqual(['extra-blocks/countdown', 'forms/form', 'core/heading', 'other/unknown']);
    expect(typeof on[0]?.attrs['target']).toBe('number');
  });

  it('gives fallback blocks stable part-default ids of their own', async () => {
    const blocks: TemplateBlock[] = [{ type: 'x/y', $fallback: [{ type: 'core/paragraph' }, { type: 'core/divider' }] }];
    const opts = options({ mode: 'part-default', part: { theme: 'base', area: 'footer' } });
    const out = await resolveTemplate(blocks, opts);
    expect(out.map((b) => b.id)).toEqual([
      `b_${sha256HexSync('base/footer/0.f0').slice(0, 10)}`,
      `b_${sha256HexSync('base/footer/0.f1').slice(0, 10)}`,
    ]);
  });

  it('keeps v, keeps inner only on blocks that have it, and leaves the source untouched', async () => {
    const source: TemplateBlock[] = [{ type: 'core/heading', v: 2, attrs: { text: [{ $t: 'art.dunes' }] } }, { type: 'core/columns', inner: [] }];
    const copy = JSON.parse(JSON.stringify(source)) as TemplateBlock[];
    const out = await resolveTemplate(source, options());
    expect(out[0]?.v).toBe(2);
    expect(out[0]).not.toHaveProperty('inner');
    expect(out[1]?.inner).toEqual([]);
    expect(source).toEqual(copy);
  });

  it('leaves objects that only look like markers alone', async () => {
    const [block] = await resolveTemplate(
      [{ type: 'core/paragraph', attrs: { a: { $t: 'x', other: 1 }, b: { $media: 'photo:1' }, c: { $link: 'https://example.org' } } }],
      options(),
    );
    expect(block?.attrs).toEqual({ a: { $t: 'x', other: 1 }, b: { $media: 'photo:1' }, c: { $link: 'https://example.org' } });
  });
});

describe('$date markers', () => {
  it('gives HH:MM in the site timezone, n days after the insert', () => {
    // 2026-12-18 12:00 UTC is 13:00 in Stockholm (CET).
    const now = Date.UTC(2026, 11, 18, 12, 0);
    expect(new Date(resolveDateMarker(90, '09:00', 'Europe/Stockholm', now)).toISOString()).toBe('2027-03-18T08:00:00.000Z');
    // 2027-04-18 is in summer time (CEST, UTC+2).
    expect(new Date(resolveDateMarker(121, '09:00', 'Europe/Stockholm', now)).toISOString()).toBe('2027-04-18T07:00:00.000Z');
    expect(new Date(resolveDateMarker(0, '23:30', 'UTC', now)).toISOString()).toBe('2026-12-18T23:30:00.000Z');
  });

  it('counts days from the local date, not the UTC one', () => {
    // 23:30 UTC on 18 December is already 19 December in Helsinki.
    const now = Date.UTC(2026, 11, 18, 23, 30);
    expect(new Date(resolveDateMarker(1, '10:00', 'Europe/Helsinki', now)).toISOString()).toBe('2026-12-20T08:00:00.000Z');
  });

  it('falls back to UTC for a zone Intl does not know', () => {
    const now = Date.UTC(2026, 0, 1, 0, 0);
    expect(new Date(resolveDateMarker(2, '12:00', 'Not/AZone', now)).toISOString()).toBe('2026-01-03T12:00:00.000Z');
  });
});
