// The editor's accessibility checks (PLAN 16.3, 13.11, 12.7, 12.8, D59): axe-core with the WCAG 2.0, 2.1 and 2.2 A
// and AA tags on the editor with a block selected, with the block library open, with the list view open and in the
// dark scheme, where the canvas keeps the theme's light colors (13.17); and every editor action reached and used
// from the keyboard alone: the top bar (Tab between its controls, the arrow keys inside its toolbar), the block
// toolbar (Alt+F10, and its Tab stop just before the selected block) and its menu, the Move to dialog, the block
// shortcuts, undo and redo, adding a block from the library, the list view, the publish dialog and the settings
// panel. Dialogs and menus give focus back to the control that opened them.
import type { Locator, Page } from '@playwright/test';
import { expectNoAxeViolations } from '../helpers/a11y.js';
import { bid, column, columns, doc, heading, paragraph, type Block } from '../helpers/content.js';
import { canvasBlock, handleOf, openLibrary, openListView, rowOf } from '../helpers/dnd.js';
import { canvasOrder, expect, expectOrder, newBlockId, openEditor, seedAndOpen, selectBlock, test, topButton } from '../helpers/editor.js';
import { en } from '../helpers/i18n.js';

const PARAGRAPH = en('blocks.paragraph.title');
const [ONE, TWO, THREE] = [bid('one'), bid('two'), bid('three')];

function axePage() {
  const image: Block = { id: bid('img'), type: 'core/image', attrs: {} };
  return doc(
    heading('head', 2, 'Opening hours'),
    paragraph('one', 'The bakery opens at seven.'),
    columns('cols', [column('ca', [paragraph('inca', 'Bread on the left.')]), column('cb', [image])]),
    paragraph('two', 'Coffee until four.'),
  );
}

const threeParagraphs = () => doc(paragraph('one', 'One.'), paragraph('two', 'Two.'), paragraph('three', 'Three.'));

/** A short description of the focused element, for messages. */
function focused(page: Page): Promise<string> {
  return page.evaluate(() => {
    const el = document.activeElement;
    if (el === null) return 'nothing';
    return `${el.tagName.toLowerCase()} "${el.getAttribute('aria-label') ?? el.textContent?.trim().slice(0, 40) ?? ''}"`;
  });
}

/** True when `locator` holds the focus. */
function hasFocus(locator: Locator): Promise<boolean> {
  return locator.evaluate((el) => el === document.activeElement);
}

/** Presses `key` until `target` has focus, at most `max` times; fails with where the focus went. */
async function pressUntil(page: Page, key: string, target: Locator, max = 40): Promise<void> {
  for (let i = 0; i < max; i++) {
    if (await hasFocus(target)) return;
    await page.keyboard.press(key);
  }
  expect(await hasFocus(target), `${key} did not reach the control; focus is on ${await focused(page)}`).toBe(true);
}

/** Whether the focused element draws a focus indicator (an outline or a box shadow). */
function focusRingShown(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    const el = document.activeElement;
    if (el === null) return false;
    const style = getComputedStyle(el);
    const outline = style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0;
    return outline || style.boxShadow !== 'none';
  });
}

test.describe('axe on the editor', () => {
  test('with a block selected', async ({ page, seed }) => {
    await seedAndOpen(page, seed, 'Axe, block selected', axePage());
    await selectBlock(page, ONE);
    await expect(page.getByRole('toolbar', { name: en('editor.toolbar.label', { block: PARAGRAPH }) })).toBeVisible();
    await expectNoAxeViolations(page, { name: 'editor-block-selected' });
  });

  test('with the block library open', async ({ page, seed }) => {
    await seedAndOpen(page, seed, 'Axe, library', axePage());
    await selectBlock(page, ONE);
    await openLibrary(page);
    await expectNoAxeViolations(page, { name: 'editor-library' });
  });

  test('with the list view open', async ({ page, seed }) => {
    await seedAndOpen(page, seed, 'Axe, list view', axePage());
    await selectBlock(page, TWO);
    await openListView(page);
    await expectNoAxeViolations(page, { name: 'editor-list-view' });
  });
});

// PLAN 13.17: the admin follows the dark scheme, and the canvas keeps the theme's light colors. The pull quote on
// the demo Home has no background of its own, so it shows whether the theme's text sits on the theme's page color.
test('in the dark scheme the canvas keeps the theme colors, and axe finds no violation', async ({ page, admin }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  const pages = (await (await admin.api.get('/api/v1/posts', { params: { type: 'page', perPage: 100 } })).json()) as { items: { id: number; title: string }[] };
  const home = pages.items.find((p) => p.title === 'Home');
  if (home === undefined) throw new Error('The demo has no page "Home"');
  await openEditor(page, home.id);
  const quote = page.locator('[data-fo-canvas] .fo-quote-pull');
  await expect(quote).toBeVisible();
  await quote.scrollIntoViewIfNeeded();

  const seen = await page.evaluate(() => {
    /** A color as the computed rgb() string, read through a probe element. */
    const rgb = (value: string): string => {
      const probe = document.createElement('span');
      probe.style.color = value;
      document.body.append(probe);
      const out = getComputedStyle(probe).color;
      probe.remove();
      return out;
    };
    const root = getComputedStyle(document.documentElement);
    const canvas = getComputedStyle(document.querySelector('[data-fo-canvas]') as Element);
    const scroller = getComputedStyle(document.querySelector('[data-fo-canvas-scroller]') as Element);
    return {
      adminScheme: root.colorScheme,
      themeBase: rgb(root.getPropertyValue('--fo-color-base').trim()),
      canvasScheme: canvas.colorScheme,
      canvasBackground: canvas.backgroundColor,
      scrollerScheme: scroller.colorScheme,
      scrollerBackground: scroller.backgroundColor,
    };
  });
  expect(seen.adminScheme).toBe('dark');
  expect(seen).toMatchObject({
    canvasScheme: 'light',
    canvasBackground: seen.themeBase,
    scrollerScheme: 'light',
    scrollerBackground: seen.themeBase,
  });
  await expectNoAxeViolations(page, { name: 'editor-dark' });
});

test.describe('the editor from the keyboard', () => {
  test('Tab reaches every top bar control in visual order, with a focus ring, and the arrows walk its toolbar', async ({ page, seed }) => {
    await seedAndOpen(page, seed, 'Top bar keys', threeParagraphs());
    const bar = page.locator('[data-fo-top-bar]');
    const tools = page.getByRole('toolbar', { name: en('editor.topbar.tools') });
    const addBlock = topButton(page, 'editor.topbar.inserter');

    await page.locator('body').focus();
    await pressUntil(page, 'Tab', addBlock);

    // Tab stops: the toolbar is one stop, then each control after it, until focus leaves the bar.
    const stops: { name: string; x: number }[] = [];
    for (let i = 0; i < 20; i++) {
      const inBar = await page.evaluate(() => document.activeElement?.closest('[data-fo-top-bar]') !== null);
      if (!inBar) break;
      expect(await focusRingShown(page), `no focus ring on ${await focused(page)}`).toBe(true);
      stops.push(
        await page.evaluate(() => {
          const el = document.activeElement as HTMLElement;
          return { name: el.getAttribute('aria-label') ?? el.textContent?.trim() ?? '', x: el.getBoundingClientRect().left };
        }),
      );
      await page.keyboard.press('Tab');
    }
    const xs = stops.map((s) => s.x);
    expect(xs, `tab order ${stops.map((s) => s.name).join(', ')}`).toEqual([...xs].sort((a, b) => a - b));

    // Inside the toolbar the arrows reach every enabled button and wrap.
    await addBlock.focus();
    const reached = new Set<string>();
    for (let i = 0; i < 8; i++) {
      reached.add(await focused(page));
      await page.keyboard.press('ArrowRight');
    }
    const enabledTools = await tools.getByRole('button').evaluateAll((els) =>
      els.filter((b) => !(b as HTMLButtonElement).disabled).map((b) => `button "${b.getAttribute('aria-label') ?? b.textContent?.trim() ?? ''}"`),
    );
    expect([...reached].sort()).toEqual([...enabledTools].sort());

    // Everything else in the bar is a Tab stop of its own.
    const outside = await bar.getByRole('button').evaluateAll((els) =>
      els
        .filter((b) => b.closest('[role="toolbar"]') === null && !(b as HTMLButtonElement).disabled && (b as HTMLElement).offsetParent !== null)
        .map((b) => b.getAttribute('aria-label') ?? b.textContent?.trim() ?? ''),
    );
    for (const name of outside) expect(stops.map((s) => s.name), `${name} is not reached with Tab`).toContain(name);
  });

  test('Alt+F10 reaches the block toolbar, the arrows walk it, and its menu and the Move to dialog work', async ({ page, seed }) => {
    await seedAndOpen(page, seed, 'Block toolbar keys', threeParagraphs());
    await selectBlock(page, ONE);
    const toolbar = page.getByRole('toolbar', { name: en('editor.toolbar.label', { block: PARAGRAPH }) });

    await page.keyboard.press('Alt+F10');
    await expect(handleOf(page, ONE)).toBeFocused();
    const reached = new Set<string>();
    for (let i = 0; i < 10; i++) {
      reached.add(await focused(page));
      await page.keyboard.press('ArrowRight');
    }
    // Move up is disabled on the first block, and the arrows pass disabled buttons by.
    const buttons = await toolbar.getByRole('button').evaluateAll((els) =>
      els.filter((b) => !(b as HTMLButtonElement).disabled).map((b) => `button "${b.getAttribute('aria-label') ?? b.textContent?.trim() ?? ''}"`),
    );
    expect(buttons).not.toContain(`button "${en('editor.toolbar.move_up')}"`);
    expect([...reached].sort()).toEqual([...buttons].sort());

    await test.step('Move down from the toolbar', async () => {
      const down = toolbar.getByRole('button', { name: en('editor.toolbar.move_down'), exact: true });
      await pressUntil(page, 'ArrowRight', down, 8);
      await page.keyboard.press('Enter');
      await expectOrder(page, [TWO, ONE, THREE]);
      // Focus follows the moved block; Alt+F10 goes back to its toolbar.
      await expect(canvasBlock(page, ONE)).toBeFocused();
      await page.keyboard.press('Alt+F10');
      await expect(handleOf(page, ONE)).toBeFocused();
    });

    await test.step('the block menu opens with Enter, the arrows walk it and Escape gives focus back', async () => {
      const more = page.getByRole('button', { name: en('editor.toolbar.more', { block: PARAGRAPH }), exact: true });
      await pressUntil(page, 'ArrowRight', more, 8);
      await page.keyboard.press('Enter');
      const menu = page.getByRole('menu', { name: en('editor.toolbar.more', { block: PARAGRAPH }) });
      await expect(menu).toBeVisible();
      const items = await menu.getByRole('menuitem').evaluateAll((els) => els.map((e) => e.textContent?.trim() ?? ''));
      expect(items).toEqual(expect.arrayContaining([en('editor.toolbar.duplicate'), en('editor.toolbar.move_to'), en('editor.toolbar.remove', { block: PARAGRAPH })]));
      const seen = new Set<string>();
      for (let i = 0; i < items.length; i++) {
        seen.add((await page.evaluate(() => document.activeElement?.textContent?.trim())) ?? '');
        await page.keyboard.press('ArrowDown');
      }
      expect([...seen].sort()).toEqual([...items].sort());
      await page.keyboard.press('Escape');
      await expect(menu).toHaveCount(0);
      await expect(more).toBeFocused();
    });

    await test.step('Move to: the dialog is used with the keyboard alone', async () => {
      await page.keyboard.press('Enter');
      const moveTo = page.getByRole('menuitem', { name: en('editor.toolbar.move_to'), exact: true });
      await pressUntil(page, 'ArrowDown', moveTo, 10);
      await page.keyboard.press('Enter');
      const dialog = page.getByRole('dialog', { name: en('editor.move_to.title', { block: PARAGRAPH }) });
      await expect(dialog).toBeVisible();
      const position = dialog.getByLabel(en('editor.move_to.position'), { exact: true });
      await pressUntil(page, 'Tab', position, 4);
      // Home picks the first place on the page.
      await page.keyboard.press('Home');
      await expect(position).toHaveValue('0');
      await pressUntil(page, 'Tab', dialog.getByRole('button', { name: en('editor.move_to.move'), exact: true }), 4);
      await page.keyboard.press('Enter');
      await expect(dialog).toHaveCount(0);
      await expectOrder(page, [ONE, TWO, THREE]);
    });
  });

  test('the block toolbar is the Tab stop directly before the selected block', async ({ page, seed }) => {
    await seedAndOpen(page, seed, 'Block toolbar Tab order', threeParagraphs());
    await selectBlock(page, TWO);
    const toolbar = page.getByRole('toolbar', { name: en('editor.toolbar.label', { block: PARAGRAPH }) });
    const block = canvasBlock(page, TWO);
    const more = toolbar.getByRole('button', { name: en('editor.toolbar.more', { block: PARAGRAPH }), exact: true });
    const inToolbar = () => toolbar.evaluate((el) => el.contains(document.activeElement));

    // Shift+Tab from the block goes to the toolbar, and Tab from its last control goes back to the block.
    await page.keyboard.press('Shift+Tab');
    await expect(handleOf(page, TWO)).toBeFocused();
    await page.keyboard.press('End');
    await expect(more).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(block).toBeFocused();

    // Shift+Tab from the toolbar goes to the stop before the block, and Tab from there comes back to the
    // toolbar (at the control used last), then to the block.
    await page.keyboard.press('Shift+Tab');
    await expect(more).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    expect(await inToolbar(), `focus stayed in the toolbar: ${await focused(page)}`).toBe(false);
    expect(await hasFocus(block), 'Shift+Tab from the toolbar went back to the block').toBe(false);
    await page.keyboard.press('Tab');
    await expect(more).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(block).toBeFocused();

    // Alt+F10 still goes to the toolbar's first control.
    await page.keyboard.press('Alt+F10');
    await expect(handleOf(page, TWO)).toBeFocused();
  });

  test('block shortcuts insert, duplicate and remove blocks, and undo and redo work from the keyboard', async ({ page, seed }) => {
    await seedAndOpen(page, seed, 'Shortcut keys', threeParagraphs());
    await selectBlock(page, TWO);

    await page.keyboard.press('ControlOrMeta+Shift+d');
    const copy = await newBlockId(page, [ONE, TWO, THREE]);
    await expectOrder(page, [ONE, TWO, copy, THREE]);
    await expect(canvasBlock(page, copy)).toHaveText('Two.');

    await selectBlock(page, copy);
    await page.keyboard.press('Shift+Alt+z');
    await expectOrder(page, [ONE, TWO, THREE]);

    await selectBlock(page, TWO);
    await page.keyboard.press('ControlOrMeta+Alt+y');
    const after = await newBlockId(page, [ONE, TWO, THREE]);
    await expectOrder(page, [ONE, TWO, after, THREE]);
    await page.keyboard.press('Escape');
    await expect(canvasBlock(page, after)).toBeFocused();
    await page.keyboard.press('Shift+Alt+z');
    await expectOrder(page, [ONE, TWO, THREE]);

    await selectBlock(page, TWO);
    await page.keyboard.press('ControlOrMeta+Alt+t');
    const before = await newBlockId(page, [ONE, TWO, THREE]);
    await expectOrder(page, [ONE, before, TWO, THREE]);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Shift+Alt+z');
    await expectOrder(page, [ONE, TWO, THREE]);

    await selectBlock(page, ONE);
    await page.keyboard.press('ControlOrMeta+Shift+ArrowDown');
    await expectOrder(page, [TWO, ONE, THREE]);
    await expect(canvasBlock(page, ONE)).toBeFocused();
    await page.keyboard.press('ControlOrMeta+z');
    await expectOrder(page, [ONE, TWO, THREE]);
    await page.keyboard.press('ControlOrMeta+Shift+z');
    await expectOrder(page, [TWO, ONE, THREE]);

    // The arrows move the selection between blocks, Enter edits the text and Escape selects the block again.
    await selectBlock(page, ONE);
    await page.keyboard.press('ArrowDown');
    await expect(canvasBlock(page, THREE)).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.locator(`[data-fo-canvas] [data-block-id="${THREE}"][contenteditable="true"]`)).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(canvasBlock(page, THREE)).toBeFocused();
  });

  test('a block is added from the library with the keyboard', async ({ page, seed }) => {
    await seedAndOpen(page, seed, 'Library keys', threeParagraphs());
    await selectBlock(page, TWO);
    const addBlock = topButton(page, 'editor.topbar.inserter');
    await addBlock.focus();
    await page.keyboard.press('Enter');
    await expect(addBlock).toHaveAttribute('aria-pressed', 'true');

    const search = page.locator('#fo-inserter').getByRole('searchbox', { name: en('editor.inserter.search') });
    await pressUntil(page, 'Tab', search, 20);
    await page.keyboard.type('quote', { delay: 25 });
    const item = page.locator('#fo-inserter [data-fo-inserter-item="core/quote"]');
    await expect(item).toBeVisible();
    await pressUntil(page, 'Tab', item, 6);
    const before = await canvasOrder(page);
    await page.keyboard.press('Enter');

    const quote = await newBlockId(page, before);
    await expectOrder(page, [ONE, TWO, quote, THREE]);
    await page.keyboard.press('Escape');
    await expect(canvasBlock(page, quote)).toBeFocused();
    await expect(canvasBlock(page, quote)).toHaveAttribute('aria-label', en('editor.block.label', { block: en('blocks.quote.title') }));
  });

  test('the list view is reached with Tab, walked with the arrows, and Enter selects the block', async ({ page, seed }) => {
    await seedAndOpen(page, seed, 'List view keys', threeParagraphs());
    const tools = page.getByRole('toolbar', { name: en('editor.topbar.tools') });
    const listView = tools.getByRole('button', { name: en('editor.topbar.list_view'), exact: true });
    await topButton(page, 'editor.topbar.inserter').focus();
    await pressUntil(page, 'ArrowRight', listView, 6);
    await page.keyboard.press('Enter');
    await expect(listView).toHaveAttribute('aria-pressed', 'true');

    await pressUntil(page, 'Tab', rowOf(page, ONE), 20);
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await expect(rowOf(page, THREE)).toBeFocused();
    await page.keyboard.press('ArrowUp');
    await expect(rowOf(page, TWO)).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(canvasBlock(page, TWO)).toBeFocused();

    await rowOf(page, TWO).focus();
    await page.keyboard.press('ControlOrMeta+Shift+ArrowUp');
    await expectOrder(page, [TWO, ONE, THREE]);

    // Shift+F10 opens the row menu; Escape gives focus back to the row's menu button.
    await rowOf(page, TWO).focus();
    await page.keyboard.press('Shift+F10');
    const menu = page.getByRole('menu', { name: en('editor.list_view.options', { block: 'Two.' }) });
    await expect(menu).toBeVisible();
    await expect(menu.getByRole('menuitem', { name: en('editor.list_view.move_to'), exact: true })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    await expect(rowOf(page, TWO).getByRole('button', { name: en('editor.list_view.options', { block: 'Two.' }) })).toBeFocused();
  });

  test('the publish dialog and the settings panel open and close from the keyboard, and focus goes back', async ({ page, seed }) => {
    await seedAndOpen(page, seed, 'Dialog keys', threeParagraphs());
    const publish = topButton(page, 'editor.topbar.publish');
    await publish.focus();
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog', { name: en('editor.publish.title') });
    await expect(dialog).toBeVisible();
    expect(await dialog.evaluate((el) => el.contains(document.activeElement))).toBe(true);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(publish).toBeFocused();

    await page.keyboard.press('Enter');
    await expect(dialog).toBeVisible();
    await pressUntil(page, 'Tab', dialog.getByRole('button', { name: en('editor.publish.cancel'), exact: true }), 8);
    await page.keyboard.press('Enter');
    await expect(dialog).toHaveCount(0);
    await expect(publish).toBeFocused();

    const settings = topButton(page, 'editor.topbar.settings');
    const inspector = page.locator('#fo-inspector');
    const open = (await settings.getAttribute('aria-pressed')) === 'true';
    await settings.focus();
    await page.keyboard.press('Enter');
    await expect(settings).toHaveAttribute('aria-pressed', open ? 'false' : 'true');
    await expect(inspector).toBeVisible({ visible: !open });
    await page.keyboard.press('Enter');
    await expect(settings).toHaveAttribute('aria-pressed', open ? 'true' : 'false');
    await expect(inspector).toBeVisible({ visible: open });
  });
});
