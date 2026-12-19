// Paste conversion fixtures (PLAN 12.4, 12.14): HTML from Word, Google Docs and web pages to blocks, and plain
// text to inline content.
import type { Inline, ListJSON } from '@folio/shared/richtext';
import type { Block } from '@folio/shared/schema';
import { describe, expect, it } from 'vitest';
import { embedForUrl, htmlToBlocks, singleUrl, textToInline, textToParagraphs } from '../../../src/editor/rich-text/paste';
import { plain, testRegistry } from '../store/fixtures';

const registry = testRegistry();

/** Blocks without their random ids, for comparing. */
function shape(blocks: Block[]): unknown[] {
  return blocks.map(({ id: _id, ...rest }) => rest);
}

function types(blocks: Block[]): string[] {
  return blocks.map((b) => b.type);
}

/** A Word document copied to the clipboard: conditional comments, o:p, MsoNormal and mso-list paragraphs. */
const WORD = `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word">
<head><meta charset="utf-8"><style>p.MsoNormal{margin:0cm;font-size:11.0pt}</style><!--[if gte mso 9]><xml><w:WordDocument></w:WordDocument></xml><![endif]--></head>
<body lang="EN-GB" style="tab-interval:36.0pt">
<!--StartFragment-->
<h1 style="mso-outline-level:1">Garden plan<o:p></o:p></h1>
<p class="MsoNormal">Plant the <b>tomatoes</b> in <i style="mso-bidi-font-style:normal">May</i>, says Anna.<o:p></o:p></p>
<p class="MsoNormal"><o:p>&nbsp;</o:p></p>
<p class="MsoListParagraphCxSpFirst" style="text-indent:-18.0pt;mso-list:l0 level1 lfo1"><!--[if !supportLists]--><span style="font-family:Symbol;mso-fareast-font-family:Symbol"><span style="mso-list:Ignore">·<span style="font:7.0pt &quot;Times New Roman&quot;">&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp; </span></span></span><!--[endif]-->Seeds<o:p></o:p></p>
<p class="MsoListParagraphCxSpMiddle" style="margin-left:72.0pt;mso-add-space:auto;text-indent:-18.0pt;mso-list:l0 level2 lfo1"><!--[if !supportLists]--><span style="font-family:&quot;Courier New&quot;"><span style="mso-list:Ignore">o<span style="font:7.0pt &quot;Times New Roman&quot;">&nbsp;&nbsp; </span></span></span><!--[endif]-->Basil<o:p></o:p></p>
<p class="MsoListParagraphCxSpLast" style="text-indent:-18.0pt;mso-list:l0 level1 lfo1"><!--[if !supportLists]--><span style="font-family:Symbol"><span style="mso-list:Ignore">·<span style="font:7.0pt &quot;Times New Roman&quot;">&nbsp;&nbsp; </span></span></span><!--[endif]-->Soil<o:p></o:p></p>
<p class="MsoListParagraphCxSpFirst" style="text-indent:-18.0pt;mso-list:l1 level1 lfo2"><!--[if !supportLists]--><span><span style="mso-list:Ignore">1.<span style="font:7.0pt &quot;Times New Roman&quot;">&nbsp;&nbsp; </span></span></span><!--[endif]-->Dig<o:p></o:p></p>
<p class="MsoListParagraphCxSpLast" style="text-indent:-18.0pt;mso-list:l1 level1 lfo2"><!--[if !supportLists]--><span><span style="mso-list:Ignore">2.<span style="font:7.0pt &quot;Times New Roman&quot;">&nbsp;&nbsp; </span></span></span><!--[endif]-->Water<o:p></o:p></p>
<p class="MsoNormal"><a href="https://example.com/garden">More tips</a> and <a href="javascript:alert(1)">this</a>.<o:p></o:p></p>
<!--EndFragment-->
</body></html>`;

/** Google Docs: everything inside <b style="font-weight:normal">, marks as span styles. */
const GOOGLE_DOCS = `<meta charset="utf-8"><b style="font-weight:normal;" id="docs-internal-guid-1234abcd"><p dir="ltr" style="line-height:1.38;margin-top:0pt;margin-bottom:0pt;"><span style="font-size:11pt;font-weight:400;">Plain, </span><span style="font-size:11pt;font-weight:700;">bold</span><span style="font-size:11pt;font-weight:400;font-style:italic;"> and italic</span></p><br><h2 dir="ltr"><span style="font-size:16pt;font-weight:400;">Section</span></h2><ul style="margin-top:0;margin-bottom:0;"><li dir="ltr" style="list-style-type:disc;"><p dir="ltr" role="presentation"><span>One</span></p></li><li dir="ltr"><p dir="ltr" role="presentation"><span style="text-decoration:line-through;">Two</span></p></li></ul></b>`;

describe('HTML from Word', () => {
  const { blocks, images } = htmlToBlocks(WORD, registry);

  it('makes a heading (h1 becomes h2), paragraphs and lists, and drops the empty paragraph', () => {
    expect(types(blocks)).toEqual(['core/heading', 'core/paragraph', 'core/list', 'core/list', 'core/paragraph']);
    expect(images).toBe(0);
    expect(blocks[0]?.attrs).toMatchObject({ level: 2 });
    expect(plain(blocks[0]?.attrs['text'])).toBe('Garden plan');
  });

  it('keeps bold and italic, and normalizes the spaces Word writes', () => {
    expect(blocks[1]?.attrs['text']).toEqual([
      { type: 'text', text: 'Plant the ' },
      { type: 'text', text: 'tomatoes', marks: [{ type: 'bold' }] },
      { type: 'text', text: ' in ' },
      { type: 'text', text: 'May', marks: [{ type: 'italic' }] },
      { type: 'text', text: ', says Anna.' },
    ]);
  });

  it('rebuilds Word list paragraphs as nested lists, without the bullet characters', () => {
    const bulleted = blocks[2]?.attrs['items'] as ListJSON;
    expect(bulleted.type).toBe('bulletList');
    expect(bulleted.content).toHaveLength(2);
    expect(plain(bulleted.content[0]?.content[0].content)).toBe('Seeds');
    const nested = bulleted.content[0]?.content[1] as ListJSON;
    expect(plain(nested.content[0]?.content[0].content)).toBe('Basil');
    expect(plain(bulleted.content[1]?.content[0].content)).toBe('Soil');
    const numbered = blocks[3]?.attrs['items'] as ListJSON;
    expect(numbered.type).toBe('orderedList');
    expect(numbered.content.map((i) => plain(i.content[0].content))).toEqual(['Dig', 'Water']);
  });

  it('keeps allowed links and drops the others', () => {
    expect(blocks[4]?.attrs['text']).toEqual([
      { type: 'text', text: 'More tips', marks: [{ type: 'link', attrs: { href: 'https://example.com/garden' } }] },
      { type: 'text', text: ' and this.' },
    ]);
  });
});

describe('HTML from Google Docs', () => {
  const { blocks } = htmlToBlocks(GOOGLE_DOCS, registry);

  it('ignores the not-bold wrapper and reads marks from span styles', () => {
    expect(types(blocks)).toEqual(['core/paragraph', 'core/heading', 'core/list']);
    expect(blocks[0]?.attrs['text']).toEqual([
      { type: 'text', text: 'Plain, ' },
      { type: 'text', text: 'bold', marks: [{ type: 'bold' }] },
      { type: 'text', text: ' and italic', marks: [{ type: 'italic' }] },
    ]);
    const list = blocks[2]?.attrs['items'] as ListJSON;
    expect(list.content[1]?.content[0].content).toEqual([{ type: 'text', text: 'Two', marks: [{ type: 'strike' }] }]);
  });
});

describe('HTML from a web page', () => {
  it('converts quotes, code, tables, rules, images and figures', () => {
    const html = `
      <blockquote><p>First line</p><p>Second line</p><cite>Erik</cite></blockquote>
      <pre class="language-js"><code>const a = 1;\n  return a;</code></pre>
      <table><thead><tr><th>Name</th><th>Size</th></tr></thead><tbody><tr><td>Fern</td><td><b>Big</b></td></tr></tbody></table>
      <hr>
      <p>Before<img src="https://example.com/a.png" alt="A fern"> after</p>
      <figure><img src="/b.png" alt="Moss"><figcaption>Moss <em>up close</em></figcaption></figure>
      <script>alert(1)</script><style>p{}</style>
    `;
    const { blocks, images } = htmlToBlocks(html, registry);
    expect(types(blocks)).toEqual(['core/quote', 'core/code', 'core/table', 'core/divider', 'core/paragraph', 'core/image', 'core/image']);
    expect(images).toBe(2);
    expect(blocks[0]?.attrs['body']).toEqual([
      { type: 'paragraph', content: [{ type: 'text', text: 'First line' }] },
      { type: 'paragraph', content: [{ type: 'text', text: 'Second line' }] },
    ]);
    expect(blocks[0]?.attrs['cite']).toEqual([{ type: 'text', text: 'Erik' }]);
    expect(blocks[1]?.attrs).toMatchObject({ code: 'const a = 1;\n  return a;', language: 'js' });
    expect(blocks[2]?.attrs['headRow']).toBe(true);
    const rows = blocks[2]?.attrs['rows'] as Inline[][];
    expect(rows.map((r) => r.map(plain))).toEqual([
      ['Name', 'Size'],
      ['Fern', 'Big'],
    ]);
    expect(rows[1]?.[1]).toEqual([{ type: 'text', text: 'Big', marks: [{ type: 'bold' }] }]);
    expect(plain(blocks[4]?.attrs['text'])).toBe('Before after');
    // No outside image URL is kept: the image block waits for an upload.
    expect(blocks[5]?.attrs).toMatchObject({ alt: 'A fern', mediaId: null });
    expect(JSON.stringify(blocks)).not.toContain('example.com/a.png');
    expect(blocks[6]?.attrs['caption']).toEqual([
      { type: 'text', text: 'Moss ' },
      { type: 'text', text: 'up close', marks: [{ type: 'italic' }] },
    ]);
  });

  it('nests lists up to four levels and keeps the start of an ordered list', () => {
    const html = '<ol start="4"><li>a<ul><li>b<ul><li>c<ul><li>d<ul><li>e</li></ul></li></ul></li></ul></li></ul></li></ol>';
    const list = htmlToBlocks(html, registry).blocks[0]?.attrs['items'] as ListJSON;
    expect(list.type).toBe('orderedList');
    expect(list.attrs).toEqual({ start: 4 });
    let level = list;
    for (const name of ['a', 'b', 'c']) {
      expect(plain(level.content[0]?.content[0].content)).toBe(name);
      level = level.content[0]?.content[1] as ListJSON;
    }
    // The fifth level moves up to the fourth.
    expect(level.content.map((i) => plain(i.content[0].content))).toEqual(['d', 'e']);
  });

  it('turns loose text and unknown elements into paragraphs, and br into hard breaks', () => {
    const { blocks } = htmlToBlocks('Loose <span>text</span><div>Block one<br>line two</div><section><p>Inside</p></section>', registry);
    expect(shape(blocks)).toEqual([
      { type: 'core/paragraph', attrs: { text: [{ type: 'text', text: 'Loose text' }], dropCap: false } },
      {
        type: 'core/paragraph',
        attrs: { text: [{ type: 'text', text: 'Block one' }, { type: 'hardBreak' }, { type: 'text', text: 'line two' }], dropCap: false },
      },
      { type: 'core/paragraph', attrs: { text: [{ type: 'text', text: 'Inside' }], dropCap: false } },
    ]);
  });

  it('keeps tokens copied out of the editor', () => {
    const { blocks } = htmlToBlocks('<p>© <span data-token="core/year" class="fo-token">2026</span></p>', registry);
    expect(blocks[0]?.attrs['text']).toEqual([
      { type: 'text', text: '© ' },
      { type: 'token', attrs: { name: 'core/year' } },
    ]);
  });

  it('writes blocks that are not registered as paragraphs of their text', () => {
    const small = testRegistry();
    small.unregister('core/table');
    small.unregister('core/quote');
    const { blocks } = htmlToBlocks('<table><tr><td>a</td><td>b</td></tr></table><blockquote>Said</blockquote>', small);
    expect(blocks.map((b) => plain(b.attrs['text']))).toEqual(['a b', 'Said']);
  });

  it('keeps only the marks a block allows', () => {
    const only = testRegistry();
    const heading = only.get('core/heading');
    if (heading === undefined) throw new Error('no heading');
    only.unregister('core/heading');
    only.register({ ...heading, richText: { text: { kind: 'inline', marks: ['italic'], placeholder: 'x' } } });
    const { blocks } = htmlToBlocks('<h3><b>Bold</b> <i>tilted</i></h3>', only);
    expect(blocks[0]?.attrs['text']).toEqual([
      { type: 'text', text: 'Bold ' },
      { type: 'text', text: 'tilted', marks: [{ type: 'italic' }] },
    ]);
  });
});

describe('plain text and URLs', () => {
  it('keeps line breaks as hard breaks, and blank lines as paragraphs in a paragraphs field', () => {
    expect(textToInline('one\r\ntwo')).toEqual([{ type: 'text', text: 'one' }, { type: 'hardBreak' }, { type: 'text', text: 'two' }]);
    expect(textToParagraphs('a\nb\n\nc')).toEqual([
      { type: 'paragraph', content: [{ type: 'text', text: 'a' }, { type: 'hardBreak' }, { type: 'text', text: 'b' }] },
      { type: 'paragraph', content: [{ type: 'text', text: 'c' }] },
    ]);
  });

  it('knows a single URL and the embeds it becomes', () => {
    expect(singleUrl('  https://example.com/x  ')).toBe('https://example.com/x');
    expect(singleUrl('see https://example.com')).toBeNull();
    expect(singleUrl('javascript:alert(1)')).toBeNull();
    expect(embedForUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ')).toMatchObject({ provider: 'youtube', embedId: 'dQw4w9WgXcQ' });
    expect(embedForUrl('https://vimeo.com/76979871')).toMatchObject({ provider: 'vimeo' });
    expect(embedForUrl('https://example.com/video')).toBeNull();
  });
});
