// Admin screenshots (PLAN 17.2): the install wizard's first step, the login, the dashboard in both schemes, the
// side menu help, the posts list, the media library, its details dialog and the picker, and the block editor. They
// come from the worker's demo site (a fresh server for the install step); `npm run screenshots` runs this file
// after a build, next to site.spec.ts.
//
// Each editor shot that types, drags or saves works on a page of its own, seeded here; the shots of the demo's
// Home page only select blocks and open panels, and nothing on it is saved. The tests of a file run in order in
// one worker, and the dashboard, list and media shots come first, before any test adds a draft page.
import type { APIRequestContext, Locator, Page } from '@playwright/test';
import type { ApiSession } from '../helpers/api.js';
import { bid, column, columns, createPost, doc, group, heading, paragraph, savePost, text, type Block, type FolioDoc } from '../helpers/content.js';
import { canvasBlock, dragChip, dropIndicator, handleOf, libraryItem, openLibrary, openListView, rowOf } from '../helpers/dnd.js';
import { editText, expect, openEditor, politeRegion, seedAndOpen, selectBlock, test as editorTest, typeText } from '../helpers/editor.js';
import { en } from '../helpers/i18n.js';
import { prepareShot, saveShot } from '../helpers/screenshot.js';
import { startServer } from '../helpers/server.js';

/** Fails a shot on an error in the browser console, as helpers/editor.ts does on an uncaught exception. */
const test = editorTest.extend<{ consoleErrors: string[] }>({
  consoleErrors: [
    async ({ page }, use) => {
      const errors: string[] = [];
      page.on('console', (message) => {
        if (message.type() === 'error') errors.push(message.text());
      });
      await use(errors);
      expect(errors, 'errors in the browser console').toEqual([]);
    },
    { auto: true },
  ],
});

test.beforeEach(async ({ page }) => {
  await prepareShot(page);
});

interface Item {
  id: number;
  title: string;
}

async function items(api: APIRequestContext, path: string, params: Record<string, string | number>): Promise<Item[]> {
  const res = await api.get(path, { params: { perPage: 100, ...params } });
  expect(res.ok(), `GET ${path} answered ${res.status()}`).toBe(true);
  return ((await res.json()) as { items: Item[] }).items;
}

/** The demo's media item with this title. */
async function demoMedia(api: APIRequestContext, title: string): Promise<Item> {
  const item = (await items(api, '/api/v1/media', {})).find((m) => m.title === title);
  if (!item) throw new Error(`The demo has no media item "${title}"`);
  return item;
}

/** The demo's page with this title. */
async function demoPage(api: APIRequestContext, title: string): Promise<Item> {
  const item = (await items(api, '/api/v1/posts', { type: 'page' })).find((p) => p.title === title);
  if (!item) throw new Error(`The demo has no page "${title}"`);
  return item;
}

const SPRING = 'Ideas for the spring menu';

/**
 * A draft post of the administrator's, so "Your recent drafts" and the Draft view have something in them (the demo's
 * one unpublished post is a contributor's, pending review). Added once per server.
 */
async function springDraft(admin: ApiSession): Promise<void> {
  if ((await items(admin.api, '/api/v1/posts', { type: 'post', status: 'draft' })).some((p) => p.title === SPRING)) return;
  await createPost(admin, {
    type: 'post',
    title: SPRING,
    doc: doc(paragraph('springone', 'Rhubarb buns, a wild garlic loaf and a lighter rye for the first warm days.')),
  });
}

/** Rests the pointer in the bottom right corner, away from anything with a hover outline or a help bubble. */
async function pointerAway(page: Page): Promise<void> {
  await page.mouse.move(1276, 796);
}

/** The id of the first canvas block with this class (`fo-columns`), in document order. */
async function firstOfClass(page: Page, cssClass: string): Promise<string> {
  const id = await page.locator(`[data-fo-canvas] [data-block-id].${cssClass}`).first().getAttribute('data-block-id');
  if (id === null) throw new Error(`No .${cssClass} block on the canvas`);
  return id;
}

/** Scrolls the canvas so the bottom of `block` sits `margin` px above the bottom of the window. */
async function scrollToBottomOf(block: Locator, margin: number): Promise<void> {
  await block.evaluate((el, gap) => {
    let scroller = el.parentElement;
    while (scroller && !/(auto|scroll)/.test(getComputedStyle(scroller).overflowY)) scroller = scroller.parentElement;
    if (!scroller) throw new Error('The canvas has no scrolling ancestor');
    const box = el.getBoundingClientRect();
    scroller.scrollTop += box.bottom - (window.innerHeight - gap);
  }, margin);
}

/** A top bar button by its message key. */
function topButton(page: Page, key: string): Locator {
  return page.locator('[data-fo-top-bar]').getByRole('button', { name: en(key), exact: true });
}

/** Closes the inspector, so a side panel and the canvas have the room to show two columns side by side. */
async function closeInspector(page: Page): Promise<void> {
  const toggle = topButton(page, 'editor.topbar.settings');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('#fo-inspector')).toHaveCount(0);
}

/**
 * Saves a shot of the editor once its floating parts (the block chrome and toolbar, dialogs, listboxes) have held
 * still for 250 ms, so a part that is still being placed after the last step cannot end up in the shot.
 */
async function editorShot(page: Page, name: string): Promise<void> {
  const boxes = () =>
    page.locator('[data-fo-chrome] > *, [role="dialog"], [role="listbox"]').evaluateAll((els) =>
      els
        .map((el) => {
          const r = el.getBoundingClientRect();
          return `${r.x},${r.y},${r.width},${r.height}`;
        })
        .join(' '),
    );
  let last: string | undefined;
  await expect
    .poll(
      async () => {
        const now = await boxes();
        const still = now === last;
        last = now;
        return still;
      },
      { intervals: [250] },
    )
    .toBe(true);
  await saveShot(page, name);
}

function image(name: string, mediaId: number, alt: string): Block {
  return { id: bid(name), type: 'core/image', attrs: { mediaId, alt, size: 'large', aspect: '3/2' } };
}

/** A band with the theme's surface color, as on the demo Home page. */
function band(name: string, inner: Block[]): Block {
  return { id: bid(name), type: 'core/section', attrs: { color: { background: 'surface' } }, inner };
}

/** A catering page: a heading, an intro and two columns with a heading and a paragraph each. */
function cateringDoc(): FolioDoc {
  return doc(
    heading('cathead', 2, 'Bread and cake for your table'),
    paragraph('catintro', 'Order a few days ahead and pick it up at the counter, or ask about delivery on the east bank.'),
    columns('catcols', [
      column('catbreak', [heading('breakhead', 3, 'Breakfast'), paragraph('breaktext', 'A basket of rolls, butter, cheese and jam for eight to ten people.')]),
      column('catlunch', [heading('lunchhead', 3, 'Lunch'), paragraph('lunchtext', 'Open sandwiches on rye with a pot of soup on the side, for a meeting or a long table.')]),
    ]),
  );
}

// Install, login, dashboard and lists.

test('install-setup-code.jpg: the first step of the install wizard', async ({ page }) => {
  const server = await startServer({ demo: false });
  try {
    await page.goto(`${server.url}/install`);
    await expect(page.getByRole('heading', { level: 1, name: en('install.code.heading') })).toBeVisible();
    await expect(page.getByLabel(en('install.field.setup_code'), { exact: true })).toHaveValue('');
    await pointerAway(page);
    await saveShot(page, 'install-setup-code');
  } finally {
    await server.stop();
  }
});

test('login.jpg: the admin login', async ({ page }) => {
  await page.context().clearCookies();
  await page.goto('/admin/login');
  await expect(page.getByRole('heading', { level: 1, name: en('shell.login.title') })).toBeVisible();
  await pointerAway(page);
  await saveShot(page, 'login');
});

async function openDashboard(page: Page, admin: ApiSession): Promise<void> {
  await springDraft(admin);
  await page.goto('/admin/');
  await expect(page.getByRole('heading', { level: 1, name: en('shell.screen.dashboard') })).toBeVisible();
  await expect(page.getByRole('link', { name: en('dashboard.count_posts', { count: 4 }) })).toBeVisible();
  await expect(page.getByRole('link', { name: en('dashboard.count_media', { count: 5 }) })).toBeVisible();
  await expect(page.getByRole('link', { name: SPRING, exact: true })).toBeVisible();
  await pointerAway(page);
}

test('dashboard.jpg: the phase 1 dashboard', async ({ page, admin }) => {
  await openDashboard(page, admin);
  await saveShot(page, 'dashboard');
});

test('admin-dark.jpg: the dashboard in the dark scheme', async ({ page, admin }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await openDashboard(page, admin);
  await saveShot(page, 'admin-dark');
});

test('menu-help.jpg: the help bubble of Pages beside the side menu', async ({ page }) => {
  await page.goto('/admin/pages');
  await expect(page.getByRole('heading', { level: 1, name: en('shell.screen.pages') })).toBeVisible();
  await expect(page.getByRole('link', { name: 'About us', exact: true })).toBeVisible();
  await page.getByRole('navigation').getByRole('link', { name: en('shell.menu.pages'), exact: true }).hover();
  await expect(page.getByRole('tooltip')).toBeVisible();
  await saveShot(page, 'menu-help');
});

test('posts-list.jpg: the posts list with its status views', async ({ page, admin }) => {
  await springDraft(admin);
  await page.goto('/admin/posts');
  await expect(page.getByRole('heading', { level: 1, name: en('shell.screen.posts') })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Sourdough on Saturdays', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: SPRING, exact: true })).toBeVisible();
  await pointerAway(page);
  await saveShot(page, 'posts-list');
});

// Media.

test('media-library.jpg: the library grid with the type filter and search', async ({ page }) => {
  await page.goto('/admin/media');
  await expect(page.getByRole('heading', { level: 1, name: en('shell.screen.media') })).toBeVisible();
  await expect(page.getByRole('region', { name: en('media.library.items') }).getByRole('listitem')).toHaveCount(5);
  await pointerAway(page);
  await saveShot(page, 'media-library');
});

test('media-details.jpg: the details dialog with "Used in"', async ({ page }) => {
  await page.goto('/admin/media');
  await page.getByRole('button', { name: /Birches by the brook/ }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading', { name: en('media.details.used_in', { count: 4 }) })).toBeVisible();
  await pointerAway(page);
  await saveShot(page, 'media-details');
});

test('media-picker.jpg: the media picker of an image block, one image chosen', async ({ page, seed }) => {
  await seedAndOpen(
    page,
    seed,
    'Our oven',
    doc(paragraph('ovenintro', 'The oven came from a bakery two towns away.'), { id: bid('ovenimage'), type: 'core/image', attrs: {} }),
  );
  await selectBlock(page, bid('ovenimage'));
  await canvasBlock(page, bid('ovenimage')).getByRole('button', { name: en('blocks.media.library'), exact: true }).click();
  const dialog = page.getByRole('dialog', { name: en('media.picker.title_for', { field: en('blocks.image.title') }) });
  await expect(dialog).toBeVisible();
  // The radio button sits under its thumbnail, so the click goes to the label, as a person's does.
  await dialog.locator('label', { hasText: 'The bank in autumn' }).click();
  await expect(dialog.getByRole('radio', { name: 'The bank in autumn' })).toBeChecked();
  await expect(dialog.getByRole('button', { name: en('media.picker.select'), exact: true })).toBeEnabled();
  await pointerAway(page);
  await editorShot(page, 'media-picker');
});

test('media-alt-warning.jpg: an image without alt text, flagged in the toolbar and the inspector', async ({ page, seed, admin }) => {
  const dusk = await demoMedia(admin.api, 'The brook at dusk');
  await seedAndOpen(
    page,
    seed,
    'Evenings by the brook',
    doc(image('duskimage', dusk.id, ''), paragraph('duskintro', 'On summer evenings we keep the back room open until nine.')),
  );
  await selectBlock(page, bid('duskimage'));
  await expect(page.getByRole('button', { name: en('editor.toolbar.no_alt') })).toBeVisible();
  await expect(page.locator('#fo-inspector').getByText(en('editor.inspector.alt_missing', { count: 1 }))).toBeVisible();
  await pointerAway(page);
  await editorShot(page, 'media-alt-warning');
});

// Editor.

/** Opens the demo's Home page in the editor and returns the id of its "What we make" band (the first section). */
async function openHome(page: Page, api: APIRequestContext): Promise<string> {
  const home = await demoPage(api, 'Home');
  await openEditor(page, home.id);
  const id = await firstOfClass(page, 'fo-section');
  await expect(canvasBlock(page, id).locator('.fo-columns')).toBeVisible();
  return id;
}

/** Home with its band selected, scrolled so the cover's buttons, the band and the quote below are all in view. */
async function homeWithBand(page: Page, api: APIRequestContext): Promise<void> {
  const id = await openHome(page, api);
  await selectBlock(page, id);
  await expect(page.locator('#fo-inspector')).toBeVisible();
  await scrollToBottomOf(canvasBlock(page, id), 90);
  await pointerAway(page);
}

test('editor.jpg: the Home page with its cover, columns and text, a block selected and the inspector open', async ({ page, admin }) => {
  await homeWithBand(page, admin.api);
  await editorShot(page, 'editor');
});

test('editor-dark.jpg: the editor in the dark scheme', async ({ page, admin }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await homeWithBand(page, admin.api);
  await editorShot(page, 'editor-dark');
});

test('editor-mobile-preview.jpg: the canvas at phone width with the columns stacked', async ({ page, admin }) => {
  const id = await openHome(page, admin.api);
  await topButton(page, 'editor.topbar.device_mobile').click();
  const content = page.locator('[data-fo-canvas] .fo-content[data-device="mobile"]');
  await expect(content).toBeVisible();
  // The Mobile width of PLAN 2.3 and 4.10.
  await expect.poll(() => content.evaluate((el) => el.getBoundingClientRect().width)).toBe(390);
  await canvasBlock(page, id).locator('.fo-columns').scrollIntoViewIfNeeded();
  await pointerAway(page);
  await editorShot(page, 'editor-mobile-preview');
});

test('editor-drag-drop.jpg: an Image dragged from the library into a column, the drop line showing', async ({ page, seed }) => {
  await seedAndOpen(page, seed, 'Catering', cateringDoc());
  await closeInspector(page);
  await openLibrary(page);
  const item = libraryItem(page, 'core/image');
  await expect(item).toBeVisible();
  const from = await item.boundingBox();
  const target = await canvasBlock(page, bid('lunchtext')).boundingBox();
  if (from === null || target === null) throw new Error('The library item or the target is not visible');
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  // Past the 6 px activation distance first (12.7), then over the lower half of the paragraph in the second column.
  await page.mouse.move(from.x + from.width / 2 + 4, from.y + from.height / 2 + 8, { steps: 2 });
  await expect(dragChip(page)).toBeVisible();
  await page.mouse.move(target.x + target.width / 2, target.y + target.height * 0.55, { steps: 10 });
  await expect(dropIndicator(page, { parent: bid('catlunch'), index: 2, surface: 'canvas' })).toBeVisible();
  await editorShot(page, 'editor-drag-drop');
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await expect(dragChip(page)).toHaveCount(0);
});

test('editor-nested-layout.jpg: a group inside columns inside a section, selected, with the list view open', async ({ page, seed }) => {
  const week = band('menuband', [
    heading('menuhead', 2, 'At the counter'),
    columns('menucols', [
      column('menuleft', [group('menubread', [heading('breadhead', 3, 'Bread'), paragraph('breadtext', 'Rye, wheat and a seeded loaf on Saturdays.')])]),
      column('menuright', [group('menucake', [heading('cakehead', 3, 'Cake'), paragraph('caketext', 'Apple cake with cream, and cardamom buns warm from the oven.')])]),
    ]),
  ]);
  await seedAndOpen(page, seed, 'This week', doc(paragraph('weekintro', 'What comes out of the oven this week.'), week));
  await closeInspector(page);
  await openListView(page);
  await selectBlock(page, bid('menucake'));
  await expect(rowOf(page, bid('menucake'))).toHaveAttribute('aria-selected', 'true');
  await pointerAway(page);
  await editorShot(page, 'editor-nested-layout');
});

test('editor-rich-text.jpg: the text controls of the block toolbar and the link popover over a paragraph', async ({ page, seed }) => {
  await seedAndOpen(
    page,
    seed,
    'Holiday hours',
    doc(
      paragraph('holtext', [
        ...text('Over the holidays we open late and close early. '),
        ...text('Cakes for a party', [{ type: 'bold' }]),
        ...text(' need two days of notice, so '),
        ...text('order early', [{ type: 'italic' }]),
        ...text('. You find us by the footbridge.'),
      ]),
    ),
  );
  await editText(page, bid('holtext'));
  for (let i = 0; i < 'by the footbridge.'.length; i++) await page.keyboard.press('Shift+ArrowLeft');
  await page.keyboard.press('ControlOrMeta+k');
  // The address of a page on the site. A search hit would show the test server's own address and port.
  const address = page.getByLabel(en('editor.link.url'), { exact: true });
  await expect(address).toBeVisible();
  await address.click();
  await typeText(page, '/visit/');
  await pointerAway(page);
  await editorShot(page, 'editor-rich-text');
});

test('editor-slash-menu.jpg: the slash menu filtered to "ima"', async ({ page, seed }) => {
  await seedAndOpen(
    page,
    seed,
    'Our oven',
    doc(paragraph('ovenempty', ''), paragraph('ovenfirst', 'The oven came from a bakery two towns away. On a cold day it takes forty minutes to heat.')),
  );
  await editText(page, bid('ovenempty'));
  await typeText(page, '/ima');
  const menu = page.getByRole('listbox', { name: en('editor.slash.label') });
  await expect(menu).toBeVisible();
  await expect(menu.getByRole('option').first()).toContainText(en('blocks.image.title'));
  await pointerAway(page);
  await editorShot(page, 'editor-slash-menu');
});

test('editor-keyboard-move.jpg: a block lifted with the keyboard, its drop line and the announcement', async ({ page, seed }) => {
  await seedAndOpen(page, seed, 'Catering', cateringDoc());
  const id = bid('catintro');
  // Alt+F10 goes to the block toolbar; the right arrow walks to the drag handle.
  await canvasBlock(page, id).focus();
  await page.keyboard.press('Alt+F10');
  const handle = handleOf(page, id);
  for (let i = 0; i < 3 && !(await handle.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press('ArrowRight');
  await expect(handle).toBeFocused();
  await page.keyboard.press('Space');
  await expect(dragChip(page)).toBeVisible();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await expect(dropIndicator(page, { parent: bid('catbreak'), index: 1 })).toBeVisible();
  const where = en('editor.dnd.where', { parent: en('editor.dnd.column', { columns: en('blocks.columns.title'), position: 1 }) });
  await expect(politeRegion(page)).toHaveText(en('editor.dnd.move', { block: en('blocks.paragraph.title'), position: 2, count: 3, where }));
  // The live region is for screen readers and hidden on screen; for the shot its text shows in a bar at the bottom.
  await page.addStyleTag({
    content: [
      '[data-live="polite"] { position: fixed !important; left: 50% !important; bottom: 16px !important; transform: translateX(-50%);',
      'width: auto !important; height: auto !important; clip: auto !important; clip-path: none !important; overflow: visible !important;',
      'white-space: nowrap !important; margin: 0 !important; padding: 8px 14px !important; border-radius: 6px; z-index: 2147483647;',
      'background: #1d2327; color: #fff; font: 14px/1.4 system-ui, sans-serif; }',
    ].join(' '),
  });
  await pointerAway(page);
  await editorShot(page, 'editor-keyboard-move');
  await page.keyboard.press('Escape');
  await expect(dragChip(page)).toHaveCount(0);
});

test('editor-revisions.jpg: the diff of a save with an added, a changed and a moved block', async ({ page, seed, admin }) => {
  const post = await seed({
    title: 'Opening hours',
    doc: doc(
      heading('hourshead', 2, 'Opening hours'),
      paragraph('hourstext', 'We open at seven on weekdays and close at five.'),
      paragraph('hoursmon', 'Closed on Mondays.'),
    ),
  });
  await savePost(admin, post, {
    doc: doc(
      heading('hourshead', 2, 'Opening hours'),
      paragraph('hoursmon', 'Closed on Mondays.'),
      paragraph('hourstext', 'We open at eight on weekdays and close at six.'),
      paragraph('hoursxmas', 'Over the holidays we close at two.'),
    ),
  });
  await page.goto(`/admin/edit/${post.id}/revisions`);
  await expect(page.getByRole('heading', { level: 1, name: en('editor.revisions.heading', { title: 'Opening hours' }) })).toBeVisible();
  const diff = page.locator('[data-fo-diff]');
  await expect(diff.locator('ins').first()).toBeVisible();
  for (const status of ['moved', 'changed', 'added']) await expect(diff).toContainText(en(`editor.diff.status_${status}`));
  await pointerAway(page);
  await saveShot(page, 'editor-revisions');
});
