// Click-to-load embeds (PLAN 4.5, 14.9, 16.3, 18.4): a page with an embed sends no request to the provider, or
// anywhere else off the site, until the visitor presses the load button; after the press the provider's frame
// loads. Provider requests are answered with a stub page by the spec, so the run never reaches the internet.
import type { Page } from '@playwright/test';
import { expect, test } from '../helpers/server.js';
import { cspEvents, isOutside, watchPage } from '../helpers/site.js';
import { siteEn } from '../helpers/i18n.js';

const FILM = 'A short film for a slow morning';

/** Records every request that leaves the test server and answers it with a small stub page. */
async function stubOutside(page: Page, origin: string): Promise<string[]> {
  const outside: string[] = [];
  page.on('request', (request) => {
    if (isOutside(request.url(), origin)) outside.push(request.url());
  });
  await page.route(
    (url) => isOutside(url.toString(), origin),
    (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>Provider stub</title><p>Provider stub</p>' }),
  );
  return outside;
}

const cases = [
  {
    name: 'a YouTube video on a post',
    open: async (page: Page) => {
      await page.goto('/journal/');
      const href = await page.getByRole('link', { name: FILM, exact: true }).first().getAttribute('href');
      expect(href).toMatch(/^\/\d{4}\/\d{2}\/[a-z0-9-]+\/$/);
      await page.goto(href as string);
      await expect(page.getByRole('heading', { level: 1, name: FILM })).toBeVisible();
    },
    button: () => siteEn('embed.load_video'),
    figure: '.fo-embed--youtube',
    host: 'www.youtube-nocookie.com',
  },
  {
    name: 'an OpenStreetMap map on a page',
    open: async (page: Page) => {
      await page.goto('/visit/');
    },
    button: () => siteEn('embed.load_map'),
    figure: '.fo-embed--openstreetmap',
    host: 'www.openstreetmap.org',
  },
];

for (const c of cases) {
  test(`${c.name} sends nothing to the provider before the click, and loads after it`, async ({ page, folio }) => {
    const outside = await stubOutside(page, folio.url);
    const watch = await watchPage(page, folio.url);
    await c.open(page);

    const embed = page.locator(c.figure);
    await expect(embed).toHaveCount(1);
    await expect(embed.getByRole('button', { name: c.button(), exact: true })).toBeVisible();
    await embed.scrollIntoViewIfNeeded();
    // Everything the page wants has loaded; still nothing has left the site and there is no frame.
    await page.waitForLoadState('networkidle');
    expect(outside, 'requests that left the site before the click').toEqual([]);
    await expect(page.locator('iframe')).toHaveCount(0);

    const provider = page.waitForRequest((request) => new URL(request.url()).host === c.host);
    await embed.getByRole('button', { name: c.button(), exact: true }).click();
    const frame = embed.locator('iframe');
    await expect(frame).toHaveCount(1);
    expect(new URL((await frame.getAttribute('src')) ?? '').host).toBe(c.host);
    await provider;
    expect(outside.length).toBeGreaterThan(0);
    expect(outside.every((url) => new URL(url).host === c.host), `requests after the click: ${outside.join(', ')}`).toBe(true);
    await expect(frame).toHaveAttribute('title', /.+/);
    await expect(embed.getByRole('button', { name: c.button(), exact: true })).toHaveCount(0);

    expect(watch.pageErrors).toEqual([]);
    expect([...watch.csp, ...(await cspEvents(page))]).toEqual([]);
  });
}
