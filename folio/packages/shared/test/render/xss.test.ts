// The escaping rules of PLAN 4.8 against the XSS fixtures of 14.10, for the pieces every block renders with.
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { BlockRegistry, type BlockDef } from '@folio/shared/registry';
import {
  EMPTY,
  attrs,
  blockAttrs,
  html,
  jsonScript,
  renderBlockStatic,
  renderDocument,
  safeUrl,
  trustedHtml,
  type RenderContext,
  type SafeHtml,
} from '@folio/shared/render';
import {
  inlineSchema,
  inlineToHtml,
  renderInline,
  renderList,
  renderParagraphs,
  type ListItem,
  type ListJSON,
} from '@folio/shared/richtext';
import type { Block, StyleAttrs, Supports } from '@folio/shared/schema';
import {
  XSS_ESCAPED_URLS,
  XSS_PLUGIN_RESULT,
  XSS_STRINGS,
  XSS_STYLE_ATTRS,
  XSS_URLS,
  xssInline,
  xssInlineRaw,
  xssProblems,
} from '../fixtures/xss.js';

const ALL_SUPPORTS: Supports = {
  color: true,
  spacing: true,
  fontSize: true,
  width: true,
  textAlign: true,
  anchor: true,
  className: true,
  hideOn: true,
};

/** Reads escaped text back, so a test can check that escaping kept the value. */
function unescape(s: string): string {
  return s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&');
}

describe('the XSS fixtures', () => {
  it('find what they are meant to find', () => {
    expect(xssProblems('<p><script>alert(1)</script></p>')).not.toEqual([]);
    expect(xssProblems('<a href="javascript:alert(1)">x</a>')).not.toEqual([]);
    expect(xssProblems('<a href="&#106;avascript:alert(1)">x</a>')).not.toEqual([]);
    expect(xssProblems('<a href="java&#x09;script:alert(1)">x</a>')).not.toEqual([]);
    expect(xssProblems('<a href="//home.example.net">x</a>')).not.toEqual([]);
    expect(xssProblems('<img src="x" onerror="alert(1)">')).not.toEqual([]);
    expect(xssProblems('<img src=x>')).not.toEqual([]);
    expect(xssProblems("<img alt='x'>")).not.toEqual([]);
    expect(xssProblems('<svg onload="alert(1)"></svg>')).not.toEqual([]);
    expect(xssProblems('<iframe src="https://www.youtube-nocookie.com/embed/x"></iframe>')).not.toEqual([]);
    expect(xssProblems('<iframe srcdoc="x"></iframe>')).not.toEqual([]);
    expect(xssProblems('<div style="background:url(x)"></div>')).not.toEqual([]);
    expect(xssProblems('<img srcset="/a.jpg 1x, javascript:alert(1) 2x">')).not.toEqual([]);
    expect(xssProblems('<script type="application/json">{"a":"</script><script>alert(1)</script>"}</script>')).not.toEqual([]);
    expect(xssProblems(`<p>${XSS_PLUGIN_RESULT}</p>`)).not.toEqual([]);
  });

  it('pass markup that core writes', () => {
    const ok = [
      '<p class="fo-paragraph fo-has-text" style="--fo-text:var(--fo-color-accent)">Hello <strong>there</strong></p>',
      '<a href="https://home.example.net/a?b=1&amp;c=2" target="_blank" rel="nofollow noopener">x</a>',
      '<img src="/uploads/2026/12/a.jpg" srcset="/uploads/2026/12/a-640.jpg 640w, /uploads/2026/12/a.jpg 1280w" alt="" loading="lazy" decoding="async">',
      '<form role="search" method="get" action="/"><input type="search" name="s" required></form>',
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4h16"/></svg>',
      '<script type="application/ld+json">{"a":"\\u003c/script\\u003e"}</script>',
      '<div class="fo-embed-ph" data-folio-embed-src="https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ"></div>',
      '<p>a &lt; b &amp;&amp; c &gt; d</p>',
    ];
    for (const m of ok) expect(xssProblems(m), m).toEqual([]);
  });
});

describe('html`` with the fixtures (4.8 rule 1)', () => {
  it('escapes every string in content and quoted attributes, and keeps its value', () => {
    for (const s of XSS_STRINGS) {
      const out = html`<p title="${s}">${s}</p>`.value;
      expect(xssProblems(out), s).toEqual([]);
      const m = /^<p title="([^"]*)">([^<]*)<\/p>$/.exec(out);
      expect(m, s).not.toBeNull();
      expect(unescape(m?.[1] ?? '')).toBe(s);
      expect(unescape(m?.[2] ?? '')).toBe(s);
      // Single quotes are against 4.8 rule 1, but a value still cannot leave them.
      const single = /^<p data-x='([^']*)'><\/p>$/.exec(html`<p data-x='${s}'></p>`.value);
      expect(unescape(single?.[1] ?? ''), s).toBe(s);
    }
  });

  it('refuses a value that would become a tag name, an attribute or an event handler', () => {
    const tag = 'img src=x onerror=alert(1)';
    expect(() => html`<${tag}>`).toThrow(/tag name/);
    expect(() => html`</${tag}>`).toThrow(/tag name/);
    expect(() => html`<h${'1 onclick=alert(1)'}>`).toThrow(/tag name/);
    expect(() => html`<div ${'onclick'}="alert(1)">`).toThrow(/inside a tag/);
    expect(() => html`<div ${'x onclick=alert(1)'}>`).toThrow(/inside a tag/);
    expect(() => html`<div${' title="x"'}>`).toThrow(/tag name/);
    expect(() => html`<div title=${'x'}>`).toThrow(/double-quoted/);
    expect(() => html`<div title= ${'x'}>`).toThrow(/double-quoted/);
  });

  it('allows tag names, bare attribute names and SafeHtml attribute lists', () => {
    const def = { type: 'core/paragraph', supports: ALL_SUPPORTS };
    expect(html`<${'section'} class="a"></${'section'}>`.value).toBe('<section class="a"></section>');
    expect(html`<h${2}>x</h${2}>`.value).toBe('<h2>x</h2>');
    expect(html`<p${blockAttrs(def, { textAlign: 'center' })}>x</p>`.value).toBe('<p class="fo-paragraph fo-ta-center">x</p>');
    expect(html`<details ${'open'}><summary>x</summary></details>`.value).toBe('<details open><summary>x</summary></details>');
    expect(html`<a${attrs({ href: '/a', download: true })}${false}${null}${''}>x</a>`.value).toBe('<a href="/a" download>x</a>');
    expect(html`<ol${''}></ol><ul${[html` class="a"`, '']}></ul>`.value).toBe('<ol></ol><ul class="a"></ul>');
    expect(html`<!-- ${'--><script>alert(1)</script>'} --><p>${'x'}</p>`.value).toBe(
      '<!-- --&gt;&lt;script&gt;alert(1)&lt;/script&gt; --><p>x</p>',
    );
  });

  it('keeps SafeHtml quotes inside an attribute value', () => {
    const inner = html`<a href="${'/x'}">x</a>`;
    const out = html`<div title="${inner}">${inner}</div>`.value;
    expect(out).toBe('<div title="<a href=&quot;/x&quot;>x</a>"><a href="/x">x</a></div>');
    expect(xssProblems(out)).toEqual([]);
    expect(html`<div data-x='${trustedHtml(`it's`, 'core-template')}'></div>`.value).toBe(`<div data-x='it&#39;s'></div>`);
  });
});

describe('attrs() and blockAttrs() with the fixtures (4.8 rule 3)', () => {
  it('escapes every value', () => {
    for (const s of XSS_STRINGS) {
      const out = html`<img${attrs({ alt: s, title: s, 'data-x': s })}>`.value;
      expect(xssProblems(out), s).toEqual([]);
    }
  });

  it('drops hostile style attributes, every one of them', () => {
    const def = { type: 'core/paragraph', supports: ALL_SUPPORTS };
    const out = html`<p${blockAttrs(def, XSS_STYLE_ATTRS as StyleAttrs)}>x</p>`.value;
    expect(out).toBe('<p class="fo-paragraph fo-hide-mobile">x</p>');
    expect(xssProblems(out)).toEqual([]);
  });

  it('drops hostile extra styles and escapes extra classes', () => {
    const def = { type: 'core/paragraph', supports: ALL_SUPPORTS };
    const out = html`<p${blockAttrs(def, {}, {
      class: ['a" onclick="alert(1)'],
      style: { '--fo-x': 'url(javascript:alert(1))', 'x;y': '1', '--fo-ok': 'var(--fo-space-m)' },
    })}>x</p>`.value;
    expect(out).toBe('<p class="fo-paragraph a&quot; onclick=&quot;alert(1)" style="--fo-ok:var(--fo-space-m)">x</p>');
    expect(xssProblems(out)).toEqual([]);
  });
});

describe('safeUrl with the fixtures (4.6, 4.8 rule 2)', () => {
  it('gives # for every refused link', () => {
    for (const u of XSS_URLS) expect(safeUrl(u, { resolveLink: () => 'javascript:alert(1)' }), JSON.stringify(u)).toBe('#');
  });

  it('keeps allowed links, which html`` then escapes', () => {
    for (const u of XSS_ESCAPED_URLS) {
      const href = safeUrl(u);
      expect(href).toBe(u.trim());
      const out = html`<a href="${href}">x</a>`.value;
      expect(xssProblems(out), u).toEqual([]);
    }
  });

  it('checks a resolved internal link again', () => {
    const link = 'folio:post/f0e1d2c3-b4a5-4968-8776-655443322110';
    expect(safeUrl(link, { resolveLink: () => 'javascript:alert(1)' })).toBe('#');
    expect(safeUrl(link, { resolveLink: () => '//home.example.net/' })).toBe('#');
    expect(safeUrl(link, { resolveLink: () => '/about/' })).toBe('/about/');
    expect(safeUrl(link)).toBe('#');
  });
});

describe('rich text with the fixtures (4.8 rule 4)', () => {
  const ctx = { resolveLink: () => '/resolved/', token: () => XSS_PLUGIN_RESULT };

  it('renderInline escapes text and tokens and neutralizes links', () => {
    const out = renderInline(xssInlineRaw(), ctx).value;
    expect(xssProblems(out)).toEqual([]);
    const hrefs = [...out.matchAll(/href="([^"]*)"/g)].map((m) => m[1]);
    expect(hrefs.filter((h) => h === '#')).toHaveLength(XSS_URLS.length);
    expect(hrefs).toHaveLength(XSS_ESCAPED_URLS.length + XSS_URLS.length);
    expect(out).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(out).toContain('{{ 7*7 }}');
  });

  it('renderInline survives malformed values a plugin might pass', () => {
    const junk = [
      null,
      { type: 'text', text: 5 },
      { type: 'text', text: '<b>x</b>', marks: 'bold' },
      { type: 'text', text: 'y', marks: [null, { type: 'link', attrs: null }] },
      { type: 'text', text: 'z', marks: [{ type: 'link', attrs: { href: '/a', rel: ['nofollow', '" onclick="x'] } }] },
      { type: 'token' },
      { type: 'nope' },
    ] as unknown as Parameters<typeof renderInline>[0];
    const out = renderInline(junk, ctx).value;
    expect(out).toBe('&lt;b&gt;x&lt;/b&gt;y<a href="/a" rel="nofollow">z</a>');
  });

  it('xssInline passes the rich text schema, so it reaches block renders; xssInlineRaw does not', () => {
    expect(inlineSchema().safeParse(xssInline()).error).toBeUndefined();
    expect(inlineSchema().safeParse(xssInlineRaw()).success).toBe(false);
  });

  it('renderParagraphs and renderList escape the same way', () => {
    const paragraphs = [
      ...XSS_STRINGS.map((s) => ({ type: 'paragraph' as const, content: [{ type: 'text' as const, text: s }] })),
      { type: 'paragraph' as const, content: xssInline() },
    ];
    expect(xssProblems(renderParagraphs(paragraphs, ctx).value)).toEqual([]);
    const list: ListJSON = {
      type: 'orderedList',
      attrs: { start: 3 },
      content: XSS_STRINGS.map(
        (text): ListItem => ({ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] }),
      ),
    };
    expect(xssProblems(renderList(list, ctx).value)).toEqual([]);
    expect(renderList({ type: 'orderedList', attrs: { start: '1" onclick="x' as unknown as number }, content: [] }).value).toBe('<ol></ol>');
  });

  it('inlineToHtml escapes text between its markers', () => {
    const { html: out } = inlineToHtml(xssInlineRaw());
    expect(xssProblems(out)).toEqual([]);
    const markers = /<\/?(b|i|u|s|code|sub|sup)>|<br>|<a data-m="\d+">|<\/a>|<x-t data-i="\d+"><\/x-t>|<x-p data-i="\d+"><\/x-p>/g;
    expect(out.replace(markers, '')).not.toMatch(/[<>]/);
  });
});

describe('JSON in a script element (14.2)', () => {
  it('cannot close the element', () => {
    const out = html`<script type="application/ld+json">${jsonScript({ name: XSS_STRINGS, n: '\u2028\u2029' })}</script>`.value;
    expect(xssProblems(out)).toEqual([]);
    expect(out).not.toMatch(/[\u2028\u2029]/);
    const body = /<script[^>]*>([\s\S]*)<\/script>/.exec(out)?.[1] ?? '';
    expect(JSON.parse(body)).toEqual({ name: XSS_STRINGS, n: '\u2028\u2029' });
  });
});

describe('renderDocument with the fixtures (4.7 step 4)', () => {
  function def(type: string, render: BlockDef['render']): BlockDef {
    return {
      type,
      title: 'x',
      category: 'text',
      icon: 'pilcrow',
      keywords: [],
      version: 1,
      attrs: z.strictObject({ text: z.string().optional() }),
      defaults: () => ({}),
      translatable: ['text'],
      render,
    };
  }

  function ctx(mode: RenderContext['mode']): RenderContext {
    const registry = new BlockRegistry();
    registry.register(def('core/paragraph', (b) => html`<p title="${b.attrs['text'] as string}">${b.attrs['text'] as string}</p>`));
    registry.register(def('demo/plain', () => XSS_PLUGIN_RESULT as unknown as SafeHtml), 'demo');
    registry.register(def('demo/async-plain', async () => XSS_PLUGIN_RESULT as unknown as SafeHtml), 'demo');
    return {
      mode,
      lang: 'en',
      locale: 'en-GB',
      site: { title: 'Site', tagline: '', url: 'https://home.example.net', logoMediaId: null, defaultLang: 'en' },
      post: null,
      root: [],
      page: null,
      tokens: {
        palette: [],
        spacing: { xs: '4px', s: '8px', m: '16px', l: '24px', xl: '32px', '2xl': '48px' },
        fontFamilies: [],
        fontSizes: [],
        layout: { contentWidth: '40rem', wideWidth: '64rem' },
      },
      registry,
      media: () => undefined,
      imageSources: () => ({ src: '', srcset: '', sizes: '', width: 0, height: 0, sources: [] }),
      resolveLink: (href) => href,
      pattern: () => undefined,
      data: { posts: () => ({ items: [], total: 0 }), menu: () => [], languageLinks: () => [], option: <T,>() => undefined as T },
      t: (key) => key,
      token: () => '',
      formatDate: (ms) => String(ms),
      depth: 0,
      seenPatterns: new Set(),
      scriptHashes: new Set(),
      assets: new Set(),
      head: [],
      cache: {},
      firstImageDone: false,
      embedPlaceholder: () => EMPTY,
    };
  }

  const blocks: Block[] = [
    ...XSS_STRINGS.map((text, i) => ({ id: `b_xss${String(i).padStart(7, '0')}`, type: 'core/paragraph', attrs: { text } })),
    { id: 'b_plain00001', type: 'demo/plain', attrs: {} },
    { id: 'b_plain00002', type: 'demo/async-plain', attrs: {} },
    { id: 'b_unknown001', type: 'evil/"><script>alert(1)</script>', attrs: {} },
    { id: 'b_invalid001', type: 'core/paragraph', attrs: { text: 1, '"><script>alert(1)</script>': 1 } },
  ];

  it('escapes block output, plain string results and filter results on the site and in the editor', async () => {
    for (const mode of ['site', 'editor', 'preview', 'feed', 'email'] as const) {
      const out = await renderDocument(blocks, ctx(mode), {
        block: async (h, b) => (b.type === 'demo/plain' ? (XSS_PLUGIN_RESULT as unknown as SafeHtml) : h),
      });
      expect(xssProblems(out.value), mode).toEqual([]);
      expect(out.value).toContain('&lt;img src=x onerror=alert(1)&gt;&lt;script&gt;alert(1)&lt;/script&gt;');
    }
  });

  it('escapes the same way in renderBlockStatic', () => {
    for (const b of blocks) {
      for (const mode of ['site', 'editor'] as const) expect(xssProblems(renderBlockStatic(b, ctx(mode)).value)).toEqual([]);
    }
  });
});
