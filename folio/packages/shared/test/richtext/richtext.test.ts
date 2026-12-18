import { describe, expect, it } from 'vitest';
import {
  fromProseMirror,
  inlineSchema,
  inlineToHtml,
  listSchema,
  paragraphsSchema,
  renderInline,
  renderList,
  renderParagraphs,
  renderRichText,
  textOf,
  toProseMirror,
  type Inline,
  type ListJSON,
} from '@folio/shared/richtext';

const GROUP = '0f8c1a2b-3c4d-4e5f-8a9b-0c1d2e3f4a5b';

describe('schemas', () => {
  it('accepts the shapes of PLAN 4.2', () => {
    const inline: Inline = [
      { type: 'text', text: 'Hello ', marks: [{ type: 'bold' }] },
      { type: 'text', text: 'world', marks: [{ type: 'link', attrs: { href: '/x', target: '_blank', rel: ['nofollow'] } }] },
      { type: 'hardBreak' },
      { type: 'token', attrs: { name: 'core/date', args: { style: 'long' } } },
    ];
    expect(inlineSchema().safeParse(inline).success).toBe(true);
    expect(paragraphsSchema().safeParse([{ type: 'paragraph' }, { type: 'paragraph', content: inline }]).success).toBe(true);
  });

  it('refuses empty text, long text, unknown keys and bad links', () => {
    const s = inlineSchema();
    expect(s.safeParse([{ type: 'text', text: '' }]).success).toBe(false);
    expect(s.safeParse([{ type: 'text', text: 'x'.repeat(20001) }]).success).toBe(false);
    expect(s.safeParse([{ type: 'text', text: 'x', style: 'color:red' }]).success).toBe(false);
    expect(s.safeParse([{ type: 'image', attrs: { src: 'x' } }]).success).toBe(false);
    const bad = s.safeParse([{ type: 'text', text: 'x', marks: [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }] }]);
    expect(bad.success).toBe(false);
    expect(bad.error?.issues[0]).toMatchObject({ code: 'custom', params: { code: 'link_not_allowed' } });
  });

  it('limits marks per field and refuses duplicates', () => {
    const s = inlineSchema({ marks: ['bold', 'italic'] });
    expect(s.safeParse([{ type: 'text', text: 'x', marks: [{ type: 'bold' }] }]).success).toBe(true);
    const code = s.safeParse([{ type: 'text', text: 'x', marks: [{ type: 'code' }] }]);
    expect(code.error?.issues[0]).toMatchObject({ params: { code: 'mark_not_allowed' } });
    expect(s.safeParse([{ type: 'text', text: 'x', marks: [{ type: 'bold' }, { type: 'bold' }] }]).success).toBe(false);
  });

  it('nests lists at most 4 deep', () => {
    const nest = (depth: number): ListJSON => ({
      type: 'bulletList',
      content: [
        {
          type: 'listItem',
          content: depth > 1 ? [{ type: 'paragraph' }, nest(depth - 1)] : [{ type: 'paragraph' }],
        },
      ],
    });
    expect(listSchema().safeParse(nest(4)).success).toBe(true);
    expect(listSchema().safeParse(nest(5)).success).toBe(false);
    expect(listSchema().safeParse({ type: 'orderedList', attrs: { start: 3 }, content: [] }).success).toBe(false);
  });
});

describe('renderInline', () => {
  it('escapes text and nests marks in the fixed order', () => {
    const out = renderInline([
      {
        type: 'text',
        text: '<b>&',
        marks: [{ type: 'code' }, { type: 'bold' }, { type: 'italic' }, { type: 'link', attrs: { href: '/a' } }],
      },
    ]);
    expect(out.value).toBe('<a href="/a"><strong><em><code>&lt;b&gt;&amp;</code></em></strong></a>');
    expect(
      renderInline([{ type: 'text', text: 'x', marks: [{ type: 'subscript' }, { type: 'strike' }, { type: 'underline' }] }]).value,
    ).toBe('<u><s><sub>x</sub></s></u>');
  });

  it('writes rel, target and noopener, and groups text in the same link', () => {
    const link = { type: 'link' as const, attrs: { href: 'https://example.com', target: '_blank' as const, rel: ['sponsored' as const] } };
    const out = renderInline([
      { type: 'text', text: 'click ', marks: [link] },
      { type: 'text', text: 'here', marks: [link, { type: 'bold' }] },
      { type: 'hardBreak' },
      { type: 'text', text: 'after' },
    ]);
    expect(out.value).toBe(
      '<a href="https://example.com" target="_blank" rel="sponsored noopener">click <strong>here</strong></a><br>after',
    );
  });

  it('makes bad links harmless and resolves internal ones', () => {
    const bad = renderInline([{ type: 'text', text: 'x', marks: [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }] }]);
    expect(bad.value).toBe('<a href="#">x</a>');
    const internal: Inline = [{ type: 'text', text: 'p', marks: [{ type: 'link', attrs: { href: `folio:post/${GROUP}` } }] }];
    expect(renderInline(internal).value).toBe('<a href="#">p</a>');
    expect(renderInline(internal, { resolveLink: () => '/en/about/' }).value).toBe('<a href="/en/about/">p</a>');
  });

  it('renders tokens as escaped text', () => {
    const inline: Inline = [{ type: 'token', attrs: { name: 'core/site-title' } }];
    expect(renderInline(inline, { token: () => '<Demo & Co>' }).value).toBe('&lt;Demo &amp; Co&gt;');
    expect(renderInline(inline).value).toBe('');
  });
});

describe('paragraphs and lists', () => {
  it('renders paragraphs and nested lists', () => {
    expect(renderParagraphs([{ type: 'paragraph', content: [{ type: 'text', text: 'a' }] }, { type: 'paragraph' }]).value).toBe(
      '<p>a</p><p></p>',
    );
    const list: ListJSON = {
      type: 'orderedList',
      attrs: { start: 3 },
      content: [
        {
          type: 'listItem',
          content: [
            { type: 'paragraph', content: [{ type: 'text', text: 'one' }] },
            { type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'sub' }] }] }] },
          ],
        },
      ],
    };
    expect(renderList(list).value).toBe('<ol start="3"><li>one<ul><li>sub</li></ul></li></ol>');
    expect(renderRichText(list).value).toBe(renderList(list).value);
    expect(textOf(list)).toBe('one\nsub');
  });

  it('textOf gives plain text', () => {
    expect(textOf([{ type: 'text', text: 'a', marks: [{ type: 'bold' }] }, { type: 'hardBreak' }, { type: 'text', text: 'b' }])).toBe(
      'a\nb',
    );
    expect(textOf([{ type: 'paragraph', content: [{ type: 'text', text: 'x' }] }, { type: 'paragraph' }])).toBe('x\n');
    expect(textOf([])).toBe('');
  });
});

describe('inlineToHtml', () => {
  it('writes markers and keeps links, tokens and placeholders aside', () => {
    const { html, kept } = inlineToHtml([
      { type: 'text', text: 'Hi {name} <3', marks: [{ type: 'bold' }] },
      { type: 'text', text: 'link', marks: [{ type: 'link', attrs: { href: '/x', rel: ['ugc'] } }, { type: 'italic' }] },
      { type: 'hardBreak' },
      { type: 'token', attrs: { name: 'core/year' } },
    ]);
    expect(html).toBe('<b>Hi <x-p data-i="0"></x-p> &lt;3</b><a data-m="0"><i>link</i></a><br><x-t data-i="0"></x-t>');
    expect(kept).toEqual({ links: [{ href: '/x', rel: ['ugc'] }], tokens: [{ name: 'core/year' }], placeholders: ['{name}'] });
  });
});

describe('ProseMirror conversion', () => {
  it('keeps allowed marks, drops others and merges text', () => {
    const pm = {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: 'a', marks: [{ type: 'bold' }, { type: 'highlight' }] },
            { type: 'text', text: 'b', marks: [{ type: 'bold' }] },
            { type: 'image', attrs: { src: 'x' } },
            { type: 'text', text: 'c', marks: [{ type: 'link', attrs: { href: 'javascript:x' } }] },
            { type: 'text', text: 'd', marks: [{ type: 'link', attrs: { href: '/d', target: '_blank', rel: 'noopener noreferrer nofollow' } }] },
          ],
        },
      ],
    };
    expect(fromProseMirror(pm, 'inline')).toEqual([
      { type: 'text', text: 'ab', marks: [{ type: 'bold' }] },
      { type: 'text', text: 'c' },
      { type: 'text', text: 'd', marks: [{ type: 'link', attrs: { href: '/d', target: '_blank', rel: ['nofollow'] } }] },
    ]);
    expect(fromProseMirror(pm, 'inline', ['italic'])).toEqual([{ type: 'text', text: 'abcd' }]);
  });

  it('round-trips the three kinds', () => {
    const inline: Inline = [
      { type: 'text', text: 'x', marks: [{ type: 'link', attrs: { href: '/x', rel: ['nofollow'] } }] },
      { type: 'hardBreak' },
      { type: 'token', attrs: { name: 'core/year', args: {} } },
    ];
    expect(fromProseMirror(toProseMirror(inline, 'inline'), 'inline')).toEqual(inline);
    const paras = [{ type: 'paragraph' as const, content: [{ type: 'text' as const, text: 'p' }] }, { type: 'paragraph' as const }];
    expect(fromProseMirror(toProseMirror(paras, 'paragraphs'), 'paragraphs')).toEqual(paras);
    const list: ListJSON = {
      type: 'orderedList',
      attrs: { start: 2 },
      content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'i' }] }] }],
    };
    expect(fromProseMirror(toProseMirror(list, 'list'), 'list')).toEqual(list);
  });

  it('gives an empty value for junk', () => {
    expect(fromProseMirror(null, 'inline')).toEqual([]);
    expect(fromProseMirror({ type: 'doc' }, 'list')).toEqual({
      type: 'bulletList',
      content: [{ type: 'listItem', content: [{ type: 'paragraph' }] }],
    });
  });
});
