// Public site screenshots (PLAN 17.2, "Public site") from the demo site: the home page in the base theme, a video
// embed as its click-to-load placeholder, and the home on a phone. `npm run screenshots` runs it, after a build.
// The demo has no menus until P2, so the phone shot shows the home without an open menu.
import { expect, test } from '../helpers/server.js';
import { PHONE, prepareShot, saveShot } from '../helpers/screenshot.js';

const HERO = 'Bread, coffee and a seat by the water';
const FILM = 'A short film for a slow morning';

test.beforeEach(async ({ page }) => {
  await prepareShot(page);
});

test('theme-base.jpg: the demo home page in the base theme', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: HERO })).toBeVisible();
  await saveShot(page, 'theme-base', { fullPage: true });
});

test('site-embed-placeholder.jpg: a video embed before the click', async ({ page }) => {
  const outside: string[] = [];
  page.on('request', (request) => {
    if (!request.url().startsWith('http://127.0.0.1')) outside.push(request.url());
  });
  await page.goto('/');
  const href = await page.getByRole('link', { name: FILM, exact: true }).first().getAttribute('href');
  expect(href).not.toBeNull();
  await page.goto(href ?? '/');
  await expect(page.getByRole('heading', { level: 1, name: FILM })).toBeVisible();
  const embed = page.locator('.fo-embed').first();
  await expect(embed.getByRole('button', { name: 'Load video' })).toBeVisible();
  await embed.scrollIntoViewIfNeeded();
  await saveShot(page, 'site-embed-placeholder');
  expect(await page.locator('iframe').count()).toBe(0);
  expect(outside).toEqual([]);
});

test('site-mobile.jpg: the home on a phone', async ({ page }) => {
  await page.setViewportSize(PHONE);
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: HERO })).toBeVisible();
  await saveShot(page, 'site-mobile');
});
