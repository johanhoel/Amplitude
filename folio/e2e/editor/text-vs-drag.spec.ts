// Text selection versus drag (PLAN 12.7 pitfalls, 12.14 `dnd`): dragging the pointer over text selects text and
// never starts a block drag, since handles are the only activators; selected text cannot be dragged into another
// block; and a block drag that starts while its text is being typed keeps the typed text, in one history step
// for the typing and one for the move.
import type { Page } from '@playwright/test';
import { bid, doc, expectSavedDoc, paragraph, plain } from '../helpers/content.js';
import { canvasBlock, dragBlock, dragChip, dropIndicator } from '../helpers/dnd.js';
import { canvasOrder, editText, expect, expectOrder, saveNow, seedAndOpen, test, topButton, typeText } from '../helpers/editor.js';

const ONE = 'Rye loaves come out of the oven at seven.';
const TWO = 'The terrace opens when the sun reaches the water.';
const THREE = 'Cardamom buns sell out first on Saturdays.';
const ids = [bid('one'), bid('two'), bid('three')];

function seedDoc() {
  return doc(paragraph('one', ONE), paragraph('two', TWO), paragraph('three', THREE));
}

/** The text of the document selection. */
function selection(page: Page): Promise<string> {
  return page.evaluate(() => window.getSelection()?.toString() ?? '');
}

/** The left and right ends of a block's first line of text, in page coordinates. */
async function lineEnds(page: Page, id: string): Promise<{ start: { x: number; y: number }; end: { x: number; y: number } }> {
  return canvasBlock(page, id).evaluate((el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    const rects = Array.from(range.getClientRects()).filter((r) => r.width > 0);
    const first = rects[0];
    const last = rects[rects.length - 1];
    if (first === undefined || last === undefined) throw new Error('The block has no text on screen');
    return {
      start: { x: first.left + 1, y: first.top + first.height / 2 },
      end: { x: last.right - 1, y: last.top + last.height / 2 },
    };
  });
}

test('dragging the pointer over a paragraph selects its text and starts no block drag', async ({ page, seed }) => {
  await seedAndOpen(page, seed, 'Select, do not drag', seedDoc());
  await editText(page, ids[1] as string, 'start');
  const { start, end } = await lineEnds(page, ids[1] as string);

  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(end.x, end.y, { steps: 12 });
  // Well past the 6 px activation distance of a block drag, and still no drag.
  await expect(dragChip(page)).toHaveCount(0);
  await expect(dropIndicator(page)).toHaveCount(0);
  await page.mouse.up();

  await expect.poll(() => selection(page)).toContain('terrace opens when the sun');
  await expect(dragChip(page)).toHaveCount(0);
  expect(await canvasOrder(page)).toEqual(ids);
  await expect(canvasBlock(page, ids[1] as string)).toHaveText(TWO);
  await expect(topButton(page, 'editor.topbar.undo')).toBeDisabled();
});

test('dragging the pointer from one paragraph down over the next starts no block drag', async ({ page, seed }) => {
  await seedAndOpen(page, seed, 'Select across blocks', seedDoc());
  await editText(page, ids[0] as string, 'start');
  const from = await lineEnds(page, ids[0] as string);
  const to = await lineEnds(page, ids[2] as string);

  await page.mouse.move(from.start.x + 20, from.start.y);
  await page.mouse.down();
  await page.mouse.move(to.end.x, to.end.y, { steps: 20 });
  await expect(dragChip(page)).toHaveCount(0);
  await expect(dropIndicator(page)).toHaveCount(0);
  await page.mouse.up();

  // The selection starts in the paragraph being edited and stays inside its text field.
  const selected = await selection(page);
  expect(selected.length).toBeGreaterThan(0);
  expect(ONE).toContain(selected);
  expect(await canvasOrder(page)).toEqual(ids);
  for (const [i, value] of [ONE, TWO, THREE].entries()) await expect(canvasBlock(page, ids[i] as string)).toHaveText(value);
  await expect(topButton(page, 'editor.topbar.undo')).toBeDisabled();
});

test('selected text dragged onto another paragraph stays where it was', async ({ page, seed }) => {
  await seedAndOpen(page, seed, 'Text stays put', seedDoc());
  await editText(page, ids[0] as string, 'end');
  // Select the last word of the first paragraph with the keyboard, then drag the selection with the mouse.
  for (let i = 0; i < 'seven.'.length; i++) await page.keyboard.press('Shift+ArrowLeft', { delay: 25 });
  await expect.poll(() => selection(page)).toBe('seven.');
  const word = await canvasBlock(page, ids[0] as string).evaluate(() => {
    const rect = window.getSelection()?.getRangeAt(0).getBoundingClientRect();
    return rect === undefined ? null : { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  });
  expect(word).not.toBeNull();
  const target = await lineEnds(page, ids[2] as string);

  await page.mouse.move(word!.x, word!.y);
  await page.mouse.down();
  await page.mouse.move(target.start.x + 30, target.start.y, { steps: 15 });
  await expect(dragChip(page)).toHaveCount(0);
  await expect(dropIndicator(page)).toHaveCount(0);
  await page.mouse.up();

  expect(await canvasOrder(page)).toEqual(ids);
  for (const [i, value] of [ONE, TWO, THREE].entries()) await expect(canvasBlock(page, ids[i] as string)).toHaveText(value);
  await expect(topButton(page, 'editor.topbar.undo')).toBeDisabled();
});

test('a block drag that starts while typing keeps the typed text', async ({ page, seed, admin }) => {
  const post = await seedAndOpen(page, seed, 'Type, then drag', seedDoc());
  await editText(page, ids[0] as string, 'end');
  await typeText(page, ' Ask for the dark crust.');
  // Straight from typing to the handle of the same block, inside the typing coalesce window.
  await dragBlock(page, ids[0] as string, canvasBlock(page, ids[2] as string), { parent: 'root', index: 3 }, { at: 'bottom' });

  await expectOrder(page, [ids[1], ids[2], ids[0]] as string[]);
  await expect(canvasBlock(page, ids[0] as string)).toHaveText(`${ONE} Ask for the dark crust.`);

  const undo = topButton(page, 'editor.topbar.undo');
  await undo.click();
  await expectOrder(page, ids);
  await expect(canvasBlock(page, ids[0] as string)).toHaveText(`${ONE} Ask for the dark crust.`);
  await undo.click();
  await expect(canvasBlock(page, ids[0] as string)).toHaveText(ONE);
  await topButton(page, 'editor.topbar.redo').click();
  await topButton(page, 'editor.topbar.redo').click();
  await expectOrder(page, [ids[1], ids[2], ids[0]] as string[]);

  await saveNow(page);
  await expectSavedDoc(admin, post.id, (saved) => {
    expect(saved.blocks.map((b) => b.id)).toEqual([ids[1], ids[2], ids[0]]);
    expect(plain(saved.blocks[2]?.attrs['text'])).toBe(`${ONE} Ask for the dark crust.`);
  });
});
