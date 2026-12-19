// Moving blocks (PLAN 12.7, 12.14 `move`): by the canvas handle, by a list view row, by the keyboard drag path
// (Space, arrows, Space), with Ctrl+Shift+arrows and with the toolbar's Move up and Move down.
import { bid, doc, getPost, paragraph, treeOf } from '../helpers/content.js';
import { canvasBlock, dragBlock, dragRow, handleOf, revealHandle } from '../helpers/dnd.js';
import { expect, expectOrder, politeRegion, saveNow, seedAndOpen, selectBlock, test, topButton } from '../helpers/editor.js';
import { en } from '../helpers/i18n.js';

const threeParagraphs = () => doc(paragraph('one', 'One.'), paragraph('two', 'Two.'), paragraph('three', 'Three.'));
const [ONE, TWO, THREE] = [bid('one'), bid('two'), bid('three')];

test('a block dragged by its handle moves to the slot the line showed', async ({ page, seed, admin }) => {
  const post = await seedAndOpen(page, seed, 'Move by handle', threeParagraphs());

  await dragBlock(page, THREE, canvasBlock(page, ONE), { parent: 'root', index: 0, surface: 'canvas', axis: 'vertical' }, { at: 'top' });

  await expectOrder(page, [THREE, ONE, TWO]);
  await expect(canvasBlock(page, THREE)).toBeFocused();
  await expect(politeRegion(page)).toHaveText(
    en('editor.dnd.drop', { block: en('blocks.paragraph.title'), position: 1, count: 3, where: en('editor.dnd.where_root') }),
  );
  await saveNow(page);
  expect(treeOf((await getPost(admin, post.id)).doc.blocks)).toEqual([THREE, ONE, TWO]);
});

test('a list view row dragged after another row moves the block on the canvas too', async ({ page, seed }) => {
  await seedAndOpen(page, seed, 'Move by list view', threeParagraphs());

  await dragRow(page, ONE, THREE, { parent: 'root', index: 3 }, 'bottom');

  await expectOrder(page, [TWO, THREE, ONE]);
  const rows = await page.getByRole('tree').locator('[data-fo-row]').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset['foRow']));
  expect(rows).toEqual([TWO, THREE, ONE]);
});

test('the keyboard drag path lifts, moves and drops a block, and focus stays on its handle', async ({ page, seed }) => {
  await seedAndOpen(page, seed, 'Move by keyboard', threeParagraphs());
  const handle = await revealHandle(page, ONE);
  await handle.focus();

  await page.keyboard.press('Space');
  await expect(politeRegion(page)).toHaveText(
    en('editor.dnd.lift', { block: en('blocks.paragraph.title'), position: 1, count: 3, where: en('editor.dnd.where_root') }),
  );
  await page.keyboard.press('ArrowDown');
  await expect(page.locator('[data-drop-indicator]')).toHaveAttribute('data-index', '2');
  await page.keyboard.press('Space');

  await expectOrder(page, [TWO, ONE, THREE]);
  await expect(handleOf(page, ONE)).toBeFocused();
  await expect(politeRegion(page)).toHaveText(
    en('editor.dnd.drop', { block: en('blocks.paragraph.title'), position: 2, count: 3, where: en('editor.dnd.where_root') }),
  );
});

test('Ctrl+Shift+arrows and the toolbar mover buttons move a block one place', async ({ page, seed }) => {
  await seedAndOpen(page, seed, 'Move one place', threeParagraphs());
  await selectBlock(page, ONE);

  await page.keyboard.press('ControlOrMeta+Shift+ArrowDown');
  await expectOrder(page, [TWO, ONE, THREE]);
  await expect(canvasBlock(page, ONE)).toBeFocused();

  const toolbar = page.getByRole('toolbar', { name: en('editor.toolbar.label', { block: en('blocks.paragraph.title') }) });
  await toolbar.getByRole('button', { name: en('editor.toolbar.move_down'), exact: true }).click();
  await expectOrder(page, [TWO, THREE, ONE]);
  await toolbar.getByRole('button', { name: en('editor.toolbar.move_up'), exact: true }).click();
  await expectOrder(page, [TWO, ONE, THREE]);

  await test.step('each move is one undo step', async () => {
    const undo = topButton(page, 'editor.topbar.undo');
    await undo.click();
    await expectOrder(page, [TWO, THREE, ONE]);
    await undo.click();
    await expectOrder(page, [TWO, ONE, THREE]);
    await undo.click();
    await expectOrder(page, [ONE, TWO, THREE]);
  });
});
