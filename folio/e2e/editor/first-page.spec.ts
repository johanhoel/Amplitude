// The phase 1 acceptance walk (PLAN 18.4): in a fresh install, the administrator creates a page, drags a Columns
// block from the library, drags an Image into the second column and uploads a JPEG into it, types a heading and
// two paragraphs with bold and a link, publishes, and sees the same content on the site at desktop and phone
// widths. Everything goes through the screen as a person would use it; the API is only read at the end to find
// the page's address.
import { expect, test, type Page } from '@playwright/test';
import { dragFromLibrary, dropIndicator, openLibrary } from '../helpers/dnd.js';
import { topButton, typeText } from '../helpers/editor.js';
import { jpeg } from '../helpers/files.js';
import { en } from '../helpers/i18n.js';
import { installSite } from '../helpers/install.js';
import { startServer, type FolioServer } from '../helpers/server.js';

test.describe.configure({ mode: 'serial' });
test.use({ viewport: { width: 1440, height: 900 } });

let server: FolioServer;

test.beforeAll(async () => {
  server = await startServer({ demo: false });
});

test.afterAll(async () => {
  await server?.stop();
});

const TITLE = 'Our workshop';
const HEADING = 'Made by hand in a small studio';
const BOLD = 'small batches of furniture';
const LINKED = 'the journal';
const ALT = 'The workbench by the window, with birch boards stacked to dry';

async function selectBackwards(page: Page, chars: number): Promise<void> {
  for (let i = 0; i < chars; i++) await page.keyboard.press('Shift+ArrowLeft', { delay: 25 });
}

test('a new page with columns, an uploaded image and formatted text is published and shown on the site', async ({ page }) => {
  test.setTimeout(90_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));

  await test.step('install the site', async () => {
    await installSite(page, server);
  });

  let postId = 0;
  await test.step('create a page from the menu', async () => {
    const pages = page.getByRole('navigation').getByRole('link', { name: en('shell.menu.pages'), exact: true });
    const addPage = page.getByRole('navigation').getByRole('link', { name: en('shell.menu.pages_new'), exact: true });
    if (!(await addPage.isVisible())) await pages.click();
    await addPage.click();
    await page.waitForURL(/\/admin\/edit\/\d+$/);
    postId = Number(/\/edit\/(\d+)$/.exec(page.url())?.[1]);
    await expect(page.locator('#fo-editor-title')).toBeFocused();
    await page.keyboard.type(TITLE, { delay: 25 });
  });

  let columnTwo = '';
  await test.step('drag Columns from the library onto the page', async () => {
    await openLibrary(page);
    const canvas = page.locator('[data-fo-canvas]');
    const box = await canvas.boundingBox();
    expect(box).not.toBeNull();
    await dragFromLibrary(page, 'core/columns', canvas, { parent: 'root', index: 0 }, { at: { x: box!.width / 2, y: Math.min(120, box!.height / 2) } });
    const empty = page.locator('[data-fo-canvas] [data-fo-empty]');
    await expect(empty).toHaveCount(2);
    columnTwo = (await empty.nth(1).getAttribute('data-fo-empty')) ?? '';
    expect(columnTwo).toMatch(/^b_[a-z0-9]{10}$/);
  });

  await test.step('drag Image into the second column and upload a JPEG', async () => {
    await dragFromLibrary(page, 'core/image', page.locator(`[data-fo-empty="${columnTwo}"]`), { parent: columnTwo, index: 0 });
    await expect(dropIndicator(page)).toHaveCount(0);
    const placeholder = page.locator(`[data-block-id="${columnTwo}"] [data-fo-media-placeholder]`);
    await expect(placeholder).toBeVisible();

    const chooser = page.waitForEvent('filechooser');
    await placeholder.getByRole('button', { name: en('blocks.media.upload'), exact: true }).click();
    const file = await jpeg({ name: 'workshop.jpg', width: 1600, height: 1000 });
    const uploaded = page.waitForResponse((r) => r.request().method() === 'POST' && /\/api\/v1\/media$/.test(r.url()));
    await (await chooser).setFiles({ name: file.name, mimeType: file.mimeType, buffer: file.buffer });
    expect((await uploaded).status()).toBe(201);

    const img = page.locator(`[data-block-id="${columnTwo}"] img`);
    await expect(img).toBeVisible();
    await expect.poll(() => img.evaluate((el) => (el as HTMLImageElement).complete && (el as HTMLImageElement).naturalWidth > 0)).toBe(true);
  });

  await test.step('give the image alt text in the block settings', async () => {
    const imageBlock = page.locator(`[data-block-id="${columnTwo}"] [data-block-id]`).first();
    await imageBlock.focus();
    const settings = topButton(page, 'editor.topbar.settings');
    if ((await settings.getAttribute('aria-pressed')) !== 'true') await settings.click();
    const inspector = page.locator('#fo-inspector');
    await expect(inspector).toBeVisible();
    await inspector.getByLabel(en('editor.inspector.attr.alt'), { exact: true }).fill(ALT);
  });

  await test.step('type a heading and two paragraphs with bold and a link', async () => {
    // Close the library, then go on from the end of the title: Enter starts the first block of the page.
    await topButton(page, 'editor.topbar.inserter').click();
    await page.locator('#fo-editor-title').click();
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await typeText(page, '## ');
    await typeText(page, HEADING);
    await page.keyboard.press('Enter');
    await typeText(page, 'We build ');
    await page.keyboard.press('ControlOrMeta+b');
    await typeText(page, BOLD);
    await page.keyboard.press('ControlOrMeta+b');
    await typeText(page, ' from local birch and oak.');
    await page.keyboard.press('Enter');
    await typeText(page, `Read about our methods in ${LINKED}`);
    await selectBackwards(page, LINKED.length);
    await page.keyboard.press('ControlOrMeta+k');
    const address = page.getByLabel(en('editor.link.url'), { exact: true });
    await expect(address).toBeVisible();
    await address.fill('/journal/');
    await page.getByRole('button', { name: en('editor.link.apply'), exact: true }).click();

    const canvas = page.locator('[data-fo-canvas]');
    await expect(canvas.locator('h2')).toHaveText(HEADING);
    await expect(canvas.locator('strong')).toHaveText(BOLD);
    await expect(canvas.locator('a[href="/journal/"]')).toHaveText(LINKED);
  });

  await test.step('publish', async () => {
    await topButton(page, 'editor.topbar.publish').click();
    const dialog = page.getByRole('dialog', { name: en('editor.publish.title') });
    await expect(dialog).toBeVisible();
    // The image has alt text, so the panel lists no image without it.
    await expect(dialog.getByText(en('editor.publish.alt_help'))).toHaveCount(0);
    const saved = page.waitForResponse((r) => r.request().method() === 'PATCH' && r.url().endsWith(`/api/v1/posts/${postId}`));
    await dialog.locator('[data-fo-publish-confirm]').click();
    expect((await saved).status()).toBe(200);
    await expect(topButton(page, 'editor.topbar.update')).toBeVisible();
  });

  const res = await page.request.get(`${server.url}/api/v1/posts/${postId}?context=edit`);
  expect(res.ok()).toBe(true);
  const post = (await res.json()) as { status: string; link: string; doc: { blocks: { type: string }[] } };
  expect(post.status).toBe('published');
  expect(post.doc.blocks.map((b) => b.type)).toEqual(['core/heading', 'core/paragraph', 'core/paragraph', 'core/columns']);
  const address = new URL(post.link, server.url).toString();

  for (const [name, width, height] of [
    ['desktop', 1440, 900],
    ['phone', 390, 844],
  ] as const) {
    await test.step(`the page on the site at ${name} width`, async () => {
      const site = await page.context().browser()!.newPage({ viewport: { width, height } });
      const consoleErrors: string[] = [];
      site.on('console', (m) => {
        if (m.type() === 'error') consoleErrors.push(m.text());
      });
      const answer = await site.goto(address);
      expect(answer?.status()).toBe(200);
      const main = site.locator('main');
      await expect(site.getByRole('heading', { level: 1, name: TITLE })).toBeVisible();
      await expect(main.locator('h2')).toHaveText(HEADING);
      await expect(main.locator('strong')).toHaveText(BOLD);
      await expect(main.locator('a[href="/journal/"]')).toHaveText(LINKED);

      const img = main.getByRole('img', { name: ALT });
      await expect(img).toBeVisible();
      await expect(img).toHaveAttribute('srcset', /\d+w/);
      await expect.poll(() => img.evaluate((el) => (el as HTMLImageElement).complete && (el as HTMLImageElement).naturalWidth > 0)).toBe(true);

      // Two columns side by side on a desktop, one above the other on a phone, and nothing wider than the screen.
      const cols = await main.locator('.fo-columns > .fo-column').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().toJSON() as DOMRect));
      expect(cols).toHaveLength(2);
      const [one, two] = cols as [DOMRect, DOMRect];
      if (name === 'desktop') {
        expect(two.left).toBeGreaterThan(one.left + one.width / 2);
        expect(Math.abs(two.top - one.top)).toBeLessThan(2);
      } else {
        expect(two.top).toBeGreaterThanOrEqual(one.bottom - 1);
      }
      expect(await site.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      expect(consoleErrors).toEqual([]);
      await site.close();
    });
  }
  expect(errors).toEqual([]);
});
