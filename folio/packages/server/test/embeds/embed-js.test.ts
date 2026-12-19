// /_folio/embed.js in Chromium (PLAN 4.5, 14.9, 18.4 site/embed.spec.ts): a page with the core/embed placeholders
// under the site CSP makes no request to a provider until a load button is pressed, by mouse or by keyboard; then the
// frame appears with the attributes of 4.5, takes focus and loads. Provider requests are answered by a route, so the
// test needs no outside network and never reaches a real provider.
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import express from 'express';
import { chromium, type Browser, type BrowserContext, type Page, type Request } from 'playwright';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { escapeHtml } from '@folio/shared/render';
import { newBlockId, type Block } from '@folio/shared/schema';
import { parseEmbedUrl } from '@folio/shared/util';
import { buildCsp } from '../../src/security/csp.js';
import { makeSite, type TestSite } from '../support.js';
import { renderSite } from './render-ctx.js';
import { EMBED_SAMPLES, OSM_URL, YOUTUBE_URL } from './samples.js';

const PROVIDER_HOST = /(^|\.)(youtube-nocookie\.com|youtube\.com|ytimg\.com|googlevideo\.com|vimeo\.com|vimeocdn\.com|spotify\.com|scdn\.co|soundcloud\.com|sndcdn\.com|openstreetmap\.org|google\.com|gstatic\.com|googleapis\.com)$/;
const FRAME_BODY = '<!doctype html><html lang="en"><title>Provider frame</title><p>Provider frame</p></html>';

// Code that runs in the page is written as strings: the server tests are type-checked without the DOM library.
const ACTIVE_TAG = 'document.activeElement ? document.activeElement.tagName : null';
/** The focused element as `<tag> <provider figure class or href>`. */
const ACTIVE_WHAT = `(() => {
  const el = document.activeElement;
  if (!el) return null;
  const figure = el.closest('figure');
  return el.tagName + ' ' + (figure ? figure.className : el.getAttribute('href'));
})()`;
/** What the cookie-consent plugin does after marketing consent (docs/plugins.md): click every load button, then put
 * focus back where it was. */
const CONSENT_CLICKS = `(() => {
  const before = document.activeElement;
  for (const button of document.querySelectorAll('[data-folio-consent-embed="marketing"] [data-folio-embed-load]')) button.click();
  if (before) before.focus();
})()`;

function embedBlock(url: string, title = ''): Block {
  const info = parseEmbedUrl(url);
  if (!info) throw new Error(`not an embed URL: ${url}`);
  return { id: newBlockId(), type: 'core/embed', attrs: { url, provider: info.provider, embedId: info.embedId, aspect: info.aspect, title } };
}

/** A page as the site sends it: the rendered blocks, blocks.css, embed.js as a file, and the site CSP. */
async function pageHtml(blocks: Block[], extra = ''): Promise<string> {
  const { html, errors } = await renderSite({ v: 1, blocks });
  if (errors.length > 0) throw new Error(`render errors: ${JSON.stringify(errors)}`);
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>${escapeHtml('Embeds')}</title>
<link rel="stylesheet" href="/_folio/blocks.css"></head>
<body><a href="#main">Skip</a><main id="main" class="fo-content">${html}${extra}</main>
<script src="/_folio/embed.js" defer></script></body></html>`;
}

describe('embed.js in Chromium', { timeout: 30_000 }, () => {
  let site: TestSite;
  let server: Server;
  let base: string;
  let browser: Browser;
  let context: BrowserContext;
  let page: Page;
  let requests: string[];
  let cspErrors: string[];
  let pageErrors: string[];
  const pages = new Map<string, string>();

  beforeAll(async () => {
    site = await makeSite();
    pages.set('/two/', await pageHtml([embedBlock(YOUTUBE_URL, 'Big Buck Bunny'), embedBlock(OSM_URL, 'Map of the streets')]));
    pages.set('/all/', await pageHtml(EMBED_SAMPLES.map((s) => embedBlock(s.url))));
    // A placeholder whose frame address is not on a provider host: plugin output gone wrong, or a tampered page.
    pages.set(
      '/foreign/',
      await pageHtml(
        [],
        '<figure class="fo-embed"><div class="fo-embed-ph" data-folio-embed-src="https://frames.folio.test/player" data-folio-embed-title="Other">' +
          '<p>Other</p><button type="button" data-folio-embed-load>Load other</button></div></figure>',
      ),
    );
    const outer = express();
    outer.get(['/two/', '/all/', '/foreign/'], (req, res) => {
      res.setHeader('Content-Security-Policy', buildCsp('site'));
      res.type('html').send(pages.get(req.path) ?? '');
    });
    outer.use(site.app);
    server = await new Promise<Server>((resolve) => {
      const s = outer.listen(0, '127.0.0.1', () => resolve(s));
    });
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    browser = await chromium.launch();
  }, 60_000);

  afterAll(async () => {
    await browser?.close();
    await new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve()));
    site?.close();
  });

  beforeEach(async () => {
    requests = [];
    cspErrors = [];
    pageErrors = [];
    context = await browser.newContext({ serviceWorkers: 'block' });
    // Anything that leaves 127.0.0.1 gets a stub page, so a loaded frame is visible to the test and nothing goes out.
    await context.route(
      (url) => url.hostname !== '127.0.0.1',
      (route) => route.fulfill({ status: 200, contentType: 'text/html', body: FRAME_BODY }),
    );
    page = await context.newPage();
    page.on('request', (r: Request) => requests.push(r.url()));
    page.on('console', (m) => {
      if (/content security policy/i.test(m.text())) cspErrors.push(m.text());
    });
    page.on('pageerror', (e) => pageErrors.push(e.message));
  });

  afterEach(async () => {
    await context.close();
    expect(cspErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });

  const outside = (): string[] => requests.filter((u) => new URL(u).hostname !== '127.0.0.1');
  const toProviders = (): string[] => requests.filter((u) => PROVIDER_HOST.test(new URL(u).hostname));

  it('makes no request to YouTube or the map host before the click', async () => {
    const res = await page.goto(`${base}/two/`, { waitUntil: 'networkidle' });
    expect(res?.headers()['content-security-policy']).toContain('frame-src https://www.youtube-nocookie.com');
    await expect.poll(() => page.locator('[data-folio-embed-load]').count()).toBe(2);
    // Hover, focus and scroll do not load anything either.
    await page.locator('[data-folio-embed-load]').first().hover();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    await page.mouse.wheel(0, 2000);
    await page.waitForTimeout(300);
    expect(await page.locator('iframe').count()).toBe(0);
    expect(toProviders()).toEqual([]);
    expect(outside()).toEqual([]);
    // The page itself, blocks.css and embed.js, all from the site.
    expect(requests.some((u) => u.endsWith('/_folio/embed.js'))).toBe(true);
  });

  it('loads the YouTube frame on a click, with the attributes of 4.5, and moves focus to it', async () => {
    await page.goto(`${base}/two/`, { waitUntil: 'networkidle' });
    const figure = page.locator('figure.fo-embed--youtube');
    const frameRequest = page.waitForRequest((r) => r.url().startsWith('https://www.youtube-nocookie.com/embed/'));
    await figure.getByRole('button', { name: 'Load video' }).click();
    const req = await frameRequest;
    expect(req.url()).toBe('https://www.youtube-nocookie.com/embed/aqz-KE-bpKQ');
    expect(req.isNavigationRequest()).toBe(true);

    const frame = figure.locator('iframe');
    await expect.poll(() => frame.count()).toBe(1);
    expect(await frame.getAttribute('src')).toBe('https://www.youtube-nocookie.com/embed/aqz-KE-bpKQ');
    expect(await frame.getAttribute('title')).toBe('Big Buck Bunny');
    expect(await frame.getAttribute('loading')).toBe('lazy');
    expect(await frame.getAttribute('referrerpolicy')).toBe('strict-origin-when-cross-origin');
    expect(await frame.getAttribute('allow')).toBe('encrypted-media; picture-in-picture; fullscreen');
    expect(await figure.locator('.fo-embed-ph').count()).toBe(0);
    expect(await page.evaluate<string | null>(ACTIVE_TAG)).toBe('IFRAME');
    // The frame loaded (here from the stub route) and the map is still a placeholder.
    await expect.poll(() => page.frames().some((f) => f.url().startsWith('https://www.youtube-nocookie.com/embed/'))).toBe(true);
    const youtubeFrame = page.frames().find((f) => f.url().startsWith('https://www.youtube-nocookie.com/'));
    await expect.poll(async () => (await youtubeFrame?.title()) ?? '').toBe('Provider frame');
    expect(await page.locator('figure.fo-embed--openstreetmap .fo-embed-ph').count()).toBe(1);
    expect(toProviders().filter((u) => u.includes('openstreetmap'))).toEqual([]);
  });

  it('loads the map with the keyboard alone: Tab to the button, then Enter', async () => {
    await page.goto(`${base}/two/`, { waitUntil: 'networkidle' });
    const mapButton = page.locator('figure.fo-embed--openstreetmap').getByRole('button', { name: 'Load map' });
    expect(await mapButton.count()).toBe(1);
    let focused = false;
    for (let n = 0; n < 12 && !focused; n++) {
      await page.keyboard.press('Tab');
      const what = (await page.evaluate<string | null>(ACTIVE_WHAT)) ?? '';
      focused = what.startsWith('BUTTON ') && what.includes('fo-embed--openstreetmap');
    }
    expect(focused).toBe(true);
    expect(toProviders()).toEqual([]);
    const frameRequest = page.waitForRequest((r) => r.url().startsWith('https://www.openstreetmap.org/export/embed.html?'));
    await page.keyboard.press('Enter');
    const req = await frameRequest;
    expect(new URL(req.url()).searchParams.get('layer')).toBe('mapnik');
    expect(new URL(req.url()).searchParams.get('marker')).toBe('59.3293,18.0686');
    const frame = page.locator('figure.fo-embed--openstreetmap iframe');
    await expect.poll(() => frame.count()).toBe(1);
    expect(await frame.getAttribute('title')).toBe('Map of the streets');
    expect(await page.evaluate<string | null>(ACTIVE_TAG)).toBe('IFRAME');
    // YouTube was never asked for.
    expect(toProviders().filter((u) => /youtube|ytimg|googlevideo/.test(u))).toEqual([]);
  });

  it('loads with Space too, and a second press on another button loads only that one', async () => {
    await page.goto(`${base}/two/`, { waitUntil: 'networkidle' });
    await page.locator('figure.fo-embed--youtube').getByRole('button').focus();
    await page.keyboard.press(' ');
    await expect.poll(() => page.locator('figure.fo-embed--youtube iframe').count()).toBe(1);
    expect(await page.locator('figure.fo-embed--openstreetmap iframe').count()).toBe(0);
    expect(toProviders().every((u) => u.startsWith('https://www.youtube-nocookie.com/'))).toBe(true);
  });

  it('loads the frame of every provider under the site CSP', async () => {
    await page.goto(`${base}/all/`, { waitUntil: 'networkidle' });
    expect(toProviders()).toEqual([]);
    for (const sample of EMBED_SAMPLES) {
      const info = parseEmbedUrl(sample.url);
      const src = info?.src ?? '';
      const frameRequest = page.waitForRequest((r) => r.url() === src);
      await page.locator(`figure.fo-embed--${sample.provider}`).getByRole('button', { name: sample.load }).click();
      await frameRequest;
      await expect.poll(() => page.locator(`figure.fo-embed--${sample.provider} iframe`).count()).toBe(1);
    }
    expect(await page.locator('iframe').count()).toBe(EMBED_SAMPLES.length);
    // Only the frame documents were requested: the routed stubs load nothing more.
    expect(toProviders().sort()).toEqual(EMBED_SAMPLES.map((s) => parseEmbedUrl(s.url)?.src ?? '').sort());
  });

  it('leaves a placeholder alone when its frame address is not on a provider host', async () => {
    await page.goto(`${base}/foreign/`, { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: 'Load other' }).click();
    await page.waitForTimeout(300);
    expect(await page.locator('iframe').count()).toBe(0);
    expect(await page.locator('.fo-embed-ph').count()).toBe(1);
    expect(outside()).toEqual([]);
  });

  it('works for the clicks a consent manager sends: every placeholder loads, focus can go back', async () => {
    await page.goto(`${base}/two/`, { waitUntil: 'networkidle' });
    await page.locator('a[href="#main"]').focus();
    await page.evaluate(CONSENT_CLICKS);
    await expect.poll(() => page.locator('iframe').count()).toBe(2);
    expect(await page.evaluate<string | null>(ACTIVE_WHAT)).toBe('A #main');
  });
});
