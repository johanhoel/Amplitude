// Undo and redo across drag and typing (PLAN 12.3, 12.14 `undo`): twenty mixed steps (typing bursts and pointer
// drags, on the page and into a group) are undone one by one back to the seeded page, then redone forward, and
// the canvas matches the state after each step both ways. A burst of typing is one step (coalesced while the
// keys go to the same field), and a drag is one step. Undoing an insert gives focus to the nearest block, and the
// keys also work with focus on the page body.
import type { Locator, Page } from '@playwright/test';
import { bid, doc, group, paragraph } from '../helpers/content.js';
import { canvasBlock, dragBlock } from '../helpers/dnd.js';
import { canvasTree, editText, expect, expectOrder, newBlockId, seedAndOpen, selectBlock, test, topButton, typeText } from '../helpers/editor.js';

/** The canvas as structure plus the text of every block. */
async function snapshot(page: Page): Promise<string> {
  const tree = await canvasTree(page);
  const texts = await page
    .locator('[data-fo-canvas] [data-block-id]')
    .evaluateAll((els) => els.map((e) => `${(e as HTMLElement).dataset['blockId']}=${e.querySelector('[data-block-id]') ? '' : (e.textContent ?? '')}`));
  return JSON.stringify({ tree, texts });
}

/** The ids of the page's top-level blocks. */
async function rootIds(page: Page): Promise<string[]> {
  const tree = await canvasTree(page);
  return tree.map((n) => (Array.isArray(n) ? n[0] : n));
}

test('twenty mixed steps of typing and dragging undo back to the start and redo to the end', async ({ page, seed }) => {
  test.setTimeout(120_000);
  const names = ['pa', 'pb', 'pc', 'pd', 'pe', 'pf', 'pg'];
  await seedAndOpen(
    page,
    seed,
    'Undo and redo',
    doc(group('box', [paragraph('gone', 'Group, first.'), paragraph('gtwo', 'Group, second.')]), ...names.map((n) => paragraph(n, `Paragraph ${n}.`))),
  );
  const states = [await snapshot(page)];

  for (let step = 0; step < 10; step++) {
    await test.step(`typing burst ${step + 1}`, async () => {
      const roots = await rootIds(page);
      const target = step % 2 === 0 ? bid('gone') : (roots[1] as string);
      await editText(page, target);
      await typeText(page, ` t${step}`);
      await expect(canvasBlock(page, target)).toContainText(` t${step}`);
      states.push(await snapshot(page));
    });

    await test.step(`drag ${step + 1}`, async () => {
      const roots = await rootIds(page);
      if (step % 2 === 0) {
        // The last paragraph on the page goes up to just after the group.
        await dragBlock(page, roots[roots.length - 1] as string, canvasBlock(page, roots[1] as string), { parent: 'root', index: 1 }, { at: 'top' });
      } else {
        // The first paragraph after the group goes into the group, after its first block.
        await dragBlock(page, roots[1] as string, canvasBlock(page, bid('gone')), { parent: bid('box'), index: 1 }, { at: 'bottom' });
      }
      await expect.poll(() => snapshot(page)).not.toBe(states[states.length - 1]);
      states.push(await snapshot(page));
    });
  }
  expect(states).toHaveLength(21);

  const undo = topButton(page, 'editor.topbar.undo');
  const redo = topButton(page, 'editor.topbar.redo');
  for (let i = states.length - 2; i >= 0; i--) {
    await undo.click();
    await expect.poll(() => snapshot(page), { message: `after undoing back to state ${i}` }).toBe(states[i]);
  }
  await expect(undo).toBeDisabled();

  for (let i = 1; i < states.length; i++) {
    await redo.click();
    await expect.poll(() => snapshot(page), { message: `after redoing to state ${i}` }).toBe(states[i]);
  }
  await expect(redo).toBeDisabled();
});

/** True when focus is on `locator` or inside it (the block's live text). */
function holdsFocus(locator: Locator): Promise<boolean> {
  return locator.evaluate((el) => el.contains(document.activeElement));
}

test('undoing an insert gives focus to the block before it, and undo and redo also work from the page body', async ({ page, seed }) => {
  const [ONE, TWO, THREE] = [bid('one'), bid('two'), bid('three')];
  await seedAndOpen(page, seed, 'Undo focus', doc(paragraph('one', 'One.'), paragraph('two', 'Two.'), paragraph('three', 'Three.')));
  await selectBlock(page, TWO);

  // Insert after: the new block's text has focus.
  await page.keyboard.press('ControlOrMeta+Alt+y');
  const added = await newBlockId(page, [ONE, TWO, THREE]);
  await expectOrder(page, [ONE, TWO, added, THREE]);
  await expect.poll(() => holdsFocus(canvasBlock(page, added))).toBe(true);

  await page.keyboard.press('ControlOrMeta+z');
  await expectOrder(page, [ONE, TWO, THREE]);
  await expect.poll(() => holdsFocus(canvasBlock(page, TWO)), { message: 'focus went to the block before the removed one' }).toBe(true);
  expect(await page.evaluate(() => document.activeElement === document.body)).toBe(false);

  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expectOrder(page, [ONE, TWO, added, THREE]);

  // With focus on the page body (a click on an empty spot, or a removed element) the keys still reach the editor.
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);
  await page.keyboard.press('ControlOrMeta+z');
  await expectOrder(page, [ONE, TWO, THREE]);
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expectOrder(page, [ONE, TWO, added, THREE]);
});
