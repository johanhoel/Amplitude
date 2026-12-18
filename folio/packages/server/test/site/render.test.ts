// Rendering a page (PLAN 8.3, 8.4, 11.11, 14.2, 14.6): the document shell, escaping, the page CSP and its script
// hashes, the page hooks and the cache headers.
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cspHash } from '@folio/shared/util';
import { html, trustedHtml } from '@folio/shared/render';
import { setOption, setOptionIn } from '../../src/db/options.js';
import { addAction, addFilter } from '../../src/runtime/hooks.js';
import { dedupeHeadItems, renderHeadItems } from '../../src/site/head.js';
import { ADMIN_PASSWORD, signIn } from '../support.js';
import { block, count, doc, paragraph, pathOf, siteFixture, type SiteFixture } from './helpers.js';

let f: SiteFixture;

beforeEach(async () => {
  f = await siteFixture();
});
afterEach(() => f.close());

function csp(res: request.Response): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const part of String(res.headers['content-security-policy'] ?? '').split(';')) {
    const [name, ...values] = part.trim().split(/\s+/);
    if (name) out[name] = values;
  }
  return out;
}

describe('the document', () => {
  it('has lang and dir, one main, one h1, a skip link to main and the stylesheets in order', async () => {
    const saved = await f.save({ title: 'Harbour days' });
    for (const path of ['/', pathOf(saved), '/no-such-place/']) {
      const res = await request(f.app).get(path);
      expect(res.text).toMatch(/^<!doctype html>\n<html lang="en" dir="ltr">/);
      expect(count(res.text, /<main\b/)).toBe(1);
      expect(count(res.text, /<h1\b/)).toBe(1);
      expect(res.text).toContain('<a class="site-skip" href="#main">Skip to content</a>');
      expect(res.text).toContain('<main id="main" tabindex="-1"');
      const styles = [...res.text.matchAll(/<link rel="stylesheet" href="([^"]+)">/g)].map((m) => m[1]?.split('?')[0]);
      expect(styles).toEqual(['/_folio/blocks.css', '/_folio/theme.css', '/themes/base/assets/content.css', '/themes/base/assets/site.css']);
      expect(res.headers['content-language']).toBe('en');
    }
  });

  it('every view keeps the shell on an empty site and with content (templates.md 7)', async () => {
    const empty = await request(f.app).get('/');
    expect(empty.text).toContain('Nothing here yet.');
    const saved = await f.save({ title: 'Harbour days', doc: doc(paragraph('The ferry left at seven.')) });
    const locked = await f.save({ title: 'Locked', password: 'open sesame' });
    const page = await f.save({ type: 'page', title: 'About' });
    const year = new Date().getUTCFullYear();
    const paths = ['/', pathOf(saved), pathOf(locked), pathOf(page), `/${year}/`, '/author/keeper/', '/category/uncategorized/', '/?s=ferry', '/?s=zebra', '/no-such-place/'];
    for (const path of paths) {
      const res = await request(f.app).get(path);
      expect(res.text, path).toMatch(/<html lang="en" dir="ltr">/);
      expect(count(res.text, /<main\b/), path).toBe(1);
      expect(count(res.text, /<h1\b/), path).toBe(1);
      const afterBody = res.text.slice(res.text.indexOf('<body'));
      expect(/<a\b[^>]*>/.exec(afterBody)?.[0], path).toBe('<a class="site-skip" href="#main">');
    }
  });

  it('writes dir="rtl" for a right-to-left site language', async () => {
    f.site.db.prepare("INSERT INTO languages (code, locale, name, url_prefix, public, position) VALUES ('ar', 'ar', 'العربية', 'ar', 1, 1)").run();
    setOption(f.site.db, 'default_language', 'ar');
    const res = await request(f.app).get('/');
    expect(res.text).toMatch(/<html lang="ar" dir="rtl">/);
  });

  it('wraps the header and footer parts of the layout and leaves out the sidebar', async () => {
    const res = await request(f.app).get('/');
    expect(res.text).toContain('<header class="fo-content fo-part fo-part-header">');
    expect(res.text).toContain('<footer class="fo-content fo-part fo-part-footer">');
    expect(res.text).not.toContain('fo-part-sidebar');
    expect(res.text).toContain('© ');
    expect(res.text).toContain(`${new Date().getUTCFullYear()} Harbour Notes`);
  });

  it('uses the sidebar layout when a page asks for it', async () => {
    const saved = await f.save({ type: 'page', title: 'With sidebar', layout: 'sidebar' });
    const res = await request(f.app).get(pathOf(saved));
    expect(res.text).toContain('<div class="site-columns">');
    expect(res.text).toContain('<aside class="fo-content fo-part fo-part-sidebar">');
    expect(res.text).toContain('fo-layout-sidebar');
  });
});

describe('escaping (4.8, 14.2)', () => {
  it('escapes titles, excerpts, the site title and search terms everywhere', async () => {
    setOptionIn(f.site.db, 'site_title', 'en', 'Notes <script>alert(1)</script>');
    const saved = await f.save({ title: '<img src=x onerror=alert(1)>', excerpt: '"><script>alert(2)</script>' });
    const pages = [await request(f.app).get('/'), await request(f.app).get(pathOf(saved)), await request(f.app).get('/?s=%3Cscript%3Ealert(3)%3C/script%3E')];
    for (const res of pages) {
      expect(res.text).not.toMatch(/<script>alert/);
      expect(res.text).not.toContain('<img src=x');
      expect(res.text).toContain('Notes &lt;script&gt;alert(1)&lt;/script&gt;');
    }
    expect(pages[1]?.text).toContain('&lt;img src=x onerror=alert(1)&gt;');
  });
});

describe('the page CSP (14.6)', () => {
  it('has no unsafe-inline scripts and hashes a trusted inline script', async () => {
    const script = 'window.folioTest = 1;';
    const saved = await f.save({ title: 'With script', doc: doc(block('core/html', { html: `<script>${script}</script>`, trusted: true })) });
    const res = await request(f.app).get(pathOf(saved));
    const policy = csp(res);
    expect(policy['script-src']).toContain("'self'");
    expect(policy['script-src']).not.toContain("'unsafe-inline'");
    expect(res.text).toContain(`<script>${script}</script>`);
    expect(policy['script-src']).toContain(`'${cspHash(script)}'`);
    expect(policy['frame-ancestors'] ?? policy['default-src']).toBeDefined();
  });

  it('loads embed.js only on pages with an embed placeholder', async () => {
    const plain = await f.save({ title: 'Plain' });
    const video = await f.save({ title: 'Video', doc: doc(block('core/embed', { url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' })) });
    expect((await request(f.app).get(pathOf(plain))).text).not.toContain('/_folio/embed.js');
    const res = await request(f.app).get(pathOf(video));
    expect(res.text).toContain('data-folio-embed-src');
    expect(res.text).toMatch(/<script src="\/_folio\/embed\.js\?v=[^"]+" defer><\/script>/);
    expect(res.text).not.toMatch(/<iframe/);
  });

  it('hashes inline scripts that site.footer adds, and http.headers cannot replace the CSP', async () => {
    const script = 'window.footerAdded = true;';
    addFilter('site.footer', (items) => [...items, trustedHtml(`<script>${script}</script>`, 'core-template')]);
    addFilter('http.headers', (headers) => ({ ...headers, 'Content-Security-Policy': "script-src 'unsafe-inline'", 'X-Extra': 'yes' }));
    const res = await request(f.app).get('/');
    expect(res.text).toContain(script);
    expect(csp(res)['script-src']).toContain(`'${cspHash(script)}'`);
    expect(csp(res)['script-src']).not.toContain("'unsafe-inline'");
    expect(res.headers['x-extra']).toBe('yes');
  });
});

describe('page hooks (9.7)', () => {
  it('runs document.title, body.class, site.head, template.context and response.html', async () => {
    addFilter('document.title', (parts) => ['Custom title', ...parts.slice(1)]);
    addFilter('body.class', (list) => [...list, 'from-plugin', 'bad"class']);
    addFilter('site.head', (items) => [...items, { key: 'seo:verify', tag: 'meta' as const, attrs: { name: 'verify', content: '"><b>' } }]);
    addFilter('template.context', (c) => ({ ...c, ext: { seo: { note: html`<b>bold</b>`, plain: '<i>plain</i>' } } }));
    addFilter('response.html', (out) => out.replace('</body>', '<!-- seen --></body>'));
    const res = await request(f.app).get('/');
    expect(res.text).toContain('<title>Custom title - Notes from the quay</title>');
    expect(res.text).toMatch(/<body class="[^"]*\bfrom-plugin\b[^"]*">/);
    expect(res.text).not.toContain('bad"class');
    expect(res.text).toContain('<meta name="verify" content="&quot;&gt;&lt;b&gt;">');
    expect(res.text).toContain('<!-- seen --></body>');
  });

  it('adds the theme settings body classes (8.6.4)', async () => {
    setOption(f.site.db, 'theme_settings:base', { headerLayout: 'centered', headerSticky: true, buttonShape: 'pill' });
    const res = await request(f.app).get('/');
    const body = /<body class="([^"]+)">/.exec(res.text)?.[1] ?? '';
    expect(body.split(' ')).toEqual(expect.arrayContaining(['fo-header-centered', 'fo-header-sticky', 'fo-buttons-pill', 'fo-page-front']));
  });
});

describe('head items', () => {
  it('replaces items by key, keeps the first position and escapes values', () => {
    const items = dedupeHeadItems([
      { key: 'title', tag: 'title', text: 'A' },
      { key: 'description', tag: 'meta', attrs: { name: 'description', content: 'one' } },
      { key: 'title', tag: 'title', text: 'B </title><script>' },
    ]);
    expect(items.map((i) => i.key)).toEqual(['title', 'description']);
    const out = renderHeadItems(items).html.toString();
    expect(out).toContain('<title>B &lt;/title&gt;&lt;script&gt;</title>');
  });

  it('writes JSON-LD with the json_script rules and hashes inline scripts', () => {
    const out = renderHeadItems([
      { key: 'ld', tag: 'script', json: { name: '</script><b>&' } },
      { key: 'inline', tag: 'script', inline: 'let a = "</script>";' },
      { key: 'bad', tag: 'meta', attrs: { onload: 'x()', name: 'ok' } },
    ]);
    const text = out.html.toString();
    expect(text).toContain('<script type="application/ld+json">{"name":"\\u003c/script\\u003e\\u003cb\\u003e\\u0026"}</script>');
    expect(text).toContain('<script>let a = "<\\/script>";</script>');
    expect(text).toContain('<meta name="ok">');
    expect(text).not.toContain('onload');
    expect(out.hashes).toEqual([`'${cspHash('let a = "<\\/script>";')}'`]);
  });
});

describe('cache headers (8.3 step 7)', () => {
  it('lets visitors revalidate and keeps protected pages private', async () => {
    const open = await f.save({ title: 'Open' });
    const locked = await f.save({ title: 'Locked', password: 'open sesame' });
    expect((await request(f.app).get(pathOf(open))).headers['cache-control']).toBe('no-cache');
    expect((await request(f.app).get(pathOf(locked))).headers['cache-control']).toBe('private, no-store');
  });

  it('reports a page as cacheable only to visitors without a session cookie (8.3 step 7)', async () => {
    const seen: Array<{ cacheable: boolean; html: string }> = [];
    addAction('response.page_sent', (e) => {
      seen.push({ cacheable: e.cacheable, html: e.html });
    });
    const last = async (): Promise<{ cacheable: boolean; html: string }> => {
      await vi.waitFor(() => expect(seen.length).toBeGreaterThan(0));
      const out = seen.pop();
      seen.length = 0;
      if (!out) throw new Error('no page_sent');
      return out;
    };
    await f.save({ title: 'Open' });
    await request(f.app).get('/');
    expect((await last()).cacheable).toBe(true);

    const { agent } = await signIn(f.site, 'keeper', ADMIN_PASSWORD);
    const signedIn = await agent.get('/');
    expect(signedIn.headers['set-cookie']).toBeUndefined();
    const page = await last();
    expect(page.html).toContain('fo-logged-in');
    expect(page.cacheable).toBe(false);

    // A session cookie the server no longer knows still marks a personal request (PLAN 8.3: no session cookie).
    for (const name of ['folio_sid', '__Host-folio_sid']) {
      await request(f.app).get('/').set('Cookie', `theme=dark; ${name}=s${'A'.repeat(43)}`);
      expect((await last()).cacheable, name).toBe(false);
    }
    await request(f.app).get('/').set('Cookie', 'not_folio_sid=1');
    expect((await last()).cacheable).toBe(true);
  });

  it('builds absolute links from site_url and never from the Host header', async () => {
    const saved = await f.save({ title: 'Harbour days' });
    const configured = await request(f.app).get(pathOf(saved)).set('Host', 'evil.example');
    expect(configured.text).toContain(`<link rel="canonical" href="http://127.0.0.1${pathOf(saved)}">`);
    setOption(f.site.db, 'site_url', '');
    const res = await request(f.app).get(pathOf(saved)).set('Host', 'evil.example');
    expect(res.status).toBe(200);
    expect(res.text).not.toContain('evil.example');
    expect(res.text).toContain(`<link rel="canonical" href="${pathOf(saved)}">`);
  });

  it('noindexes every page when search engines are asked to stay away', async () => {
    setOption(f.site.db, 'search_engines_visible', false);
    const res = await request(f.app).get('/');
    expect(res.text).toContain('<meta name="robots" content="noindex">');
    expect(res.text).not.toContain('rel="canonical"');
  });
});

describe('content', () => {
  it('renders the post document through the core blocks', async () => {
    const saved = await f.save({ title: 'Blocks', doc: doc(paragraph('First & second.')) });
    const res = await request(f.app).get(pathOf(saved));
    expect(res.text).toContain('<div class="fo-content entry-content">');
    expect(res.text).toContain('<p class="fo-paragraph">First &amp; second.</p>');
  });
});
