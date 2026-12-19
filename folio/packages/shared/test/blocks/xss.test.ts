// XSS fixtures through every text, rich text, URL and style attribute of the core blocks and through the data they
// read (media, menus, language links, posts, site settings), PLAN 4.8 and 14.10. Renders call the definitions
// directly, so values the attribute schemas would refuse still reach the renderer.
import { describe, expect, it } from 'vitest';
import { CORE_BLOCK_TYPES } from '@folio/shared/blocks';
import { EMPTY, type MediaInfo, type RenderContext } from '@folio/shared/render';
import { XSS_ESCAPED_URLS, XSS_STRINGS, XSS_STYLE_ATTRS, XSS_URLS, xssInline, xssProblems } from '../fixtures/xss.js';
import { LANGUAGES, MEDIA, MENU, makeCtx, post, registry } from './ctx.js';

const MODES: RenderContext['mode'][] = ['site', 'editor', 'feed'];

/** What a block needs besides the attribute under test to render at all. */
const BASE: Record<string, Record<string, unknown>> = {
  'core/image': { mediaId: 1 },
  'core/gallery': { items: [{ mediaId: 1, alt: '', caption: [] }] },
  'core/video': { mediaId: 4 },
  'core/audio': { mediaId: 5 },
  'core/file': { mediaId: 6 },
  'core/embed': { provider: 'youtube', embedId: 'dQw4w9WgXcQ' },
  'core/social-links': { links: [{ service: 'github', url: 'https://github.com/folio', label: '' }] },
};

function run(type: string, attrs: Record<string, unknown>, ctx?: RenderContext): string[] {
  const def = registry.get(type);
  if (def === undefined) throw new Error(type);
  const problems: string[] = [];
  for (const mode of MODES) {
    const c = ctx ?? makeCtx({ mode });
    if (ctx !== undefined) c.mode = mode;
    const block = { id: 'b_xss0000001', type, attrs: { ...def.defaults(), ...BASE[type], ...attrs } };
    c.root = [block];
    c.firstImageDone = false;
    const out = def.render(block as never, c, EMPTY);
    if (out instanceof Promise) throw new Error('core blocks render synchronously');
    problems.push(...xssProblems(out.value).map((p) => `${type} ${mode}: ${p}`));
  }
  return problems;
}

const TEXT_ATTRS: Record<string, string[]> = {
  'core/code': ['code', 'language'],
  'core/image': ['alt'],
  'core/embed': ['title'],
  'core/search': ['label', 'placeholder', 'buttonText', 'postType'],
  'core/navigation': ['location', 'menuGroup'],
  'core/post-list': ['postType'],
};

const INLINE_ATTRS: Record<string, string[]> = {
  'core/paragraph': ['text'],
  'core/heading': ['text'],
  'core/quote': ['cite'],
  'core/table': ['caption'],
  'core/button': ['label'],
  'core/image': ['caption'],
  'core/gallery': ['caption'],
  'core/video': ['caption'],
  'core/audio': ['caption'],
  'core/file': ['label'],
  'core/embed': ['caption'],
  'core/post-list': ['emptyText'],
};

const URL_ATTRS: Record<string, (url: string) => Record<string, unknown>> = {
  'core/button': (url) => ({ href: url, label: [{ type: 'text', text: 'Go' }] }),
  'core/image (custom link)': (url) => ({ linkTo: 'custom', href: url }),
  'core/image (external file)': (url) => ({ mediaId: null, externalUrl: url }),
  'core/social-links': (url) => ({ links: [{ service: 'x', url, label: 'X' }] }),
  'core/embed': (url) => ({ url }),
};

describe('XSS through the core blocks', () => {
  it('escapes every plain text attribute', () => {
    const problems: string[] = [];
    for (const [type, keys] of Object.entries(TEXT_ATTRS)) {
      for (const key of keys) for (const s of XSS_STRINGS) problems.push(...run(type, { [key]: s }));
    }
    for (const s of XSS_STRINGS) {
      problems.push(...run('core/gallery', { items: [{ mediaId: 1, alt: s, caption: [] }] }));
      problems.push(...run('core/social-links', { links: [{ service: 'github', url: 'https://github.com/folio', label: s }], style: 'pill' }));
      problems.push(...run('core/social-links', { links: [{ service: s, url: 'https://github.com/folio', label: s }] }));
      problems.push(...run('core/html', { html: s, trusted: false }));
    }
    expect(problems).toEqual([]);
  });

  it('renders every rich text attribute through renderInline', () => {
    const inline = xssInline();
    const problems: string[] = [];
    for (const [type, keys] of Object.entries(INLINE_ATTRS)) {
      for (const key of keys) problems.push(...run(type, { [key]: inline }));
    }
    problems.push(...run('core/quote', { body: [{ type: 'paragraph', content: inline }] }));
    problems.push(...run('core/table', { rows: [[inline, inline], [inline, inline]], headCol: true, footRow: true }));
    problems.push(...run('core/gallery', { items: [{ mediaId: 1, alt: '', caption: inline }] }));
    problems.push(
      ...run('core/list', {
        items: { type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'paragraph', content: inline }] }] },
      }),
    );
    expect(problems).toEqual([]);
  });

  it('never writes a script, data or protocol-relative URL, and escapes the ones the link check accepts', () => {
    const problems: string[] = [];
    for (const [name, attrs] of Object.entries(URL_ATTRS)) {
      const type = name.split(' ')[0] ?? name;
      for (const url of [...XSS_URLS, ...XSS_ESCAPED_URLS]) problems.push(...run(type, attrs(url)));
    }
    expect(problems).toEqual([]);
  });

  it('renders nothing for an external image, whatever its address', () => {
    for (const url of XSS_URLS) expect(run('core/image', { mediaId: null, externalUrl: url })).toEqual([]);
    const def = registry.get('core/image');
    for (const externalUrl of ['javascript:alert(1)', 'https://tracker.folio.test/pixel.gif', 'https://cdn.folio.test/a.jpg" onerror="alert(1)']) {
      const out = def?.render({ id: 'b_xss0000001', type: 'core/image', attrs: { ...def.defaults(), externalUrl, alt: 'A' } } as never, makeCtx(), EMPTY);
      expect(String(out), externalUrl).toBe('');
    }
  });

  it('builds embeds only from a checked provider id', () => {
    const problems: string[] = [];
    for (const s of [...XSS_STRINGS, ...XSS_URLS]) {
      for (const provider of ['youtube', 'vimeo', 'spotify', 'soundcloud', 'openstreetmap', 'google-maps', s]) {
        problems.push(...run('core/embed', { provider, embedId: s }));
      }
    }
    expect(problems).toEqual([]);
  });

  it('drops style attributes that try to break out of a class or a custom property', () => {
    const problems: string[] = [];
    for (const type of CORE_BLOCK_TYPES) problems.push(...run(type, { ...XSS_STYLE_ATTRS }));
    expect(problems).toEqual([]);
  });

  it('escapes what the blocks read from media, menus, language links, posts and the site settings', () => {
    const s = XSS_STRINGS.join(' ');
    const bad: MediaInfo = {
      id: 1,
      url: 'javascript:alert(1)//x.jpg',
      mime: 'image/jpeg"><script>alert(1)</script>',
      width: 800,
      height: 600,
      alt: s,
      focal: { x: Number.NaN, y: 2 },
      sizes: { large: { file: '"><img src=x onerror=alert(1)>.jpg', width: 400, height: 300, filesize: 1 } },
      variants: {},
    };
    const media = { ...MEDIA, 1: bad, 4: { ...bad, id: 4 }, 5: { ...bad, id: 5 }, 6: { ...bad, id: 6 }, 7: { ...bad, id: 7 } };
    const menu = MENU.map((m) => ({ ...m, label: s, url: 'javascript:alert(1)', classes: s, rel: s, target: s }));
    menu.push({ ...MENU[1]!, label: s, children: [{ ...MENU[0]!, label: s, url: 'data:text/html,<script>alert(1)</script>' }] });
    const languages = LANGUAGES.map((l) => ({ ...l, name: s, code: s, hreflang: s, url: 'vbscript:msgbox(1)' }));
    const posts = [
      post(1, s, {
        url: 'javascript:alert(1)',
        excerpt: s,
        dateText: s,
        dateIso: s,
        author: { name: s, url: 'javascript:alert(1)', avatarUrl: null },
        terms: { category: [{ id: 1, name: s, slug: 'x', url: '//evil.folio.test/', description: s }] },
        featuredImage: { url: 'javascript:alert(1)', width: 1, height: 1, alt: s, srcset: 'javascript:alert(1) 1w', sizes: s, html: EMPTY, focal: { x: 0.5, y: 0.5 } },
        sticky: true,
      }),
    ];
    const ctx = makeCtx({
      media,
      menu,
      languages,
      posts,
      site: { title: s, tagline: s, logoMediaId: 7 },
      page: { kind: 'search', path: 'javascript:alert(1)', post: null, search: s, query: { b_xss0000001: '2' } } as never,
    });
    ctx.t = (key) => s + key;
    const problems: string[] = [];
    for (const type of CORE_BLOCK_TYPES) {
      const extra: Record<string, unknown> =
        type === 'core/post-list'
          ? { count: 1, pagination: true, show: { image: true, date: true, excerpt: true, author: true, categories: true, readMore: true } }
          : type === 'core/image'
            ? { linkTo: 'media' }
            : type === 'core/gallery'
              ? { linkTo: 'media' }
              : type === 'core/video'
                ? { posterId: 1 }
                : {};
      problems.push(...run(type, extra, ctx));
    }
    expect(problems).toEqual([]);
    // The strings reached the output as text, so the blocks did render.
    const escaped = '&lt;script&gt;alert(1)&lt;/script&gt;';
    for (const type of ['core/site-title', 'core/site-tagline', 'core/navigation', 'core/language-switcher', 'core/post-list', 'core/image', 'core/gallery']) {
      const def = registry.get(type)!;
      ctx.mode = 'site';
      const block = { id: 'b_xss0000001', type, attrs: { ...def.defaults(), ...BASE[type] } };
      ctx.root = [block];
      expect(String(def.render(block as never, ctx, EMPTY)), type).toContain(escaped);
    }
  });

  it('renders the text attributes it was given as text', () => {
    const def = registry.get('core/search')!;
    const ctx = makeCtx();
    const block = { id: 'b_xss0000001', type: 'core/search', attrs: { ...def.defaults(), label: '<b>"x"</b>', placeholder: "'y'" } };
    const out = String(def.render(block as never, ctx, EMPTY));
    expect(out).toContain('>&lt;b&gt;&quot;x&quot;&lt;/b&gt;</label>');
    expect(out).toContain('placeholder="&#39;y&#39;"');
  });
});
