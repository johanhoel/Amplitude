// The block part of the keyboard checks (PLAN 16.3 `keyboard.spec.ts`, 12.7, 13.11, 18.4): a block moves with
// Space and the arrow keys, and the polite live region reads the lift, each move and the drop; a second move is
// canceled with Escape, the block is back and the cancel text is read; the arrows only stop at slots the block
// may go into; a refused slot under the pointer (a full Columns block, a column inside a column) draws no line,
// shows the not-allowed cursor and reads the refusal; and the list view rows take the same keyboard path. Focus stays on the moved block's handle after a drop or a cancel.
import type { Page } from '@playwright/test';
import { bid, column, columns, doc, paragraph, section, treeOf } from '../helpers/content.js';
import { canvasBlock, dragBlock, dragChip, dropIndicator, handleOf, openListView, rowOf } from '../helpers/dnd.js';
import { expect, expectTree, politeRegion, seedAndOpen, test, topButton } from '../helpers/editor.js';
import { en } from '../helpers/i18n.js';

const PARAGRAPH = en('blocks.paragraph.title');
const SECTION = en('blocks.section.title');
const COLUMN = en('blocks.column.title');
const COLUMNS = en('blocks.columns.title');
const onPage = en('editor.dnd.where_root');
const inColumn = (n: number) => en('editor.dnd.where', { parent: en('editor.dnd.column', { columns: COLUMNS, position: n }) });
const inParent = (name: string) => en('editor.dnd.where', { parent: name });

const [ONE, COLS, CA, INCA, CB, INCB, TWO, SEC, INSEC] = ['one', 'cols', 'ca', 'inca', 'cb', 'incb', 'two', 'sec', 'insec'].map(bid) as [
  string,
  string,
  string,
  string,
  string,
  string,
  string,
  string,
  string,
];

/** One, a Columns block with a paragraph in each column, Two, and a Section with a paragraph. */
function page() {
  return doc(
    paragraph('one', 'One.'),
    columns('cols', [column('ca', [paragraph('inca', 'In column one.')]), column('cb', [paragraph('incb', 'In column two.')])]),
    paragraph('two', 'Two.'),
    section('sec', [paragraph('insec', 'In the section.')]),
  );
}

/**
 * Selects a block and moves focus to its drag handle with the keyboard: Alt+F10 goes to the block toolbar, and
 * the right arrow walks past the parent's Select button that a nested block's toolbar starts with.
 */
async function focusHandle(p: Page, id: string) {
  await canvasBlock(p, id).focus();
  await p.keyboard.press('Alt+F10');
  const handle = handleOf(p, id);
  for (let i = 0; i < 3 && !(await handle.evaluate((el) => el === document.activeElement)); i++) await p.keyboard.press('ArrowRight');
  await expect(handle).toBeFocused();
}

test('the live region is a polite one', async ({ page: p, seed }) => {
  await seedAndOpen(p, seed, 'Live region', page());
  await expect(politeRegion(p)).toHaveAttribute('aria-live', 'polite');
  await expect(p.locator('[data-live="assertive"]')).toHaveAttribute('aria-live', 'assertive');
});

test('Space lifts a block, the arrows move it into a column and Space drops it there, each step read out', async ({ page: p, seed }) => {
  await seedAndOpen(p, seed, 'Lift, move, drop', page());
  await focusHandle(p, TWO);

  await p.keyboard.press('Space');
  await expect(politeRegion(p)).toHaveText(en('editor.dnd.lift', { block: PARAGRAPH, position: 3, count: 4, where: onPage }));
  await expect(dragChip(p)).toBeVisible();

  // Up from the page: the inside of the Columns block itself is skipped (it takes only columns), so the next
  // stop is the end of the second column.
  await p.keyboard.press('ArrowUp');
  await expect(dropIndicator(p, { parent: CB, index: 1 })).toBeVisible();
  await expect(politeRegion(p)).toHaveText(en('editor.dnd.move', { block: PARAGRAPH, position: 2, count: 2, where: inColumn(2) }));
  await p.keyboard.press('ArrowUp');
  await expect(dropIndicator(p, { parent: CB, index: 0 })).toBeVisible();
  await expect(politeRegion(p)).toHaveText(en('editor.dnd.move', { block: PARAGRAPH, position: 1, count: 2, where: inColumn(2) }));

  await p.keyboard.press('Space');
  await expect(politeRegion(p)).toHaveText(en('editor.dnd.drop', { block: PARAGRAPH, position: 1, count: 2, where: inColumn(2) }));
  await expectTree(p, [ONE, [COLS, [[CA, [INCA]], [CB, [TWO, INCB]]]], [SEC, [INSEC]]]);
  await expect(dragChip(p)).toHaveCount(0);
  await expect(dropIndicator(p)).toHaveCount(0);
  await expect(handleOf(p, TWO)).toBeFocused();
});

test('Escape cancels a second move: the block is back where it was and the cancel text is read', async ({ page: p, seed }) => {
  await seedAndOpen(p, seed, 'Cancel a move', page());
  await focusHandle(p, ONE);
  await p.keyboard.press('Space');
  await p.keyboard.press('ArrowDown');
  await expect(dropIndicator(p, { parent: CA, index: 0 })).toBeVisible();
  await p.keyboard.press('Enter');
  await expectTree(p, [[COLS, [[CA, [ONE, INCA]], [CB, [INCB]]]], TWO, [SEC, [INSEC]]]);
  await expect(handleOf(p, ONE)).toBeFocused();

  await p.keyboard.press('Space');
  await expect(politeRegion(p)).toHaveText(en('editor.dnd.lift', { block: PARAGRAPH, position: 1, count: 2, where: inColumn(1) }));
  await p.keyboard.press('ArrowDown');
  await p.keyboard.press('ArrowDown');
  await expect(dropIndicator(p, { parent: CB, index: 0 })).toBeVisible();
  await p.keyboard.press('Escape');

  await expect(politeRegion(p)).toHaveText(en('editor.dnd.cancel', { block: PARAGRAPH, position: 1, count: 2, where: inColumn(1) }));
  await expectTree(p, [[COLS, [[CA, [ONE, INCA]], [CB, [INCB]]]], TWO, [SEC, [INSEC]]]);
  await expect(dragChip(p)).toHaveCount(0);
  await expect(dropIndicator(p)).toHaveCount(0);
  await expect(handleOf(p, ONE)).toBeFocused();

  // Only the first move is in the history.
  const undo = topButton(p, 'editor.topbar.undo');
  await undo.click();
  await expectTree(p, treeOf(page().blocks));
  await expect(undo).toBeDisabled();
});

test('the arrows stop only at slots the lifted block may go into', async ({ page: p, seed }) => {
  await seedAndOpen(p, seed, 'Valid slots only', page());

  await test.step('a Section never goes into a column', async () => {
    await focusHandle(p, SEC);
    await p.keyboard.press('Space');
    await expect(politeRegion(p)).toHaveText(en('editor.dnd.lift', { block: SECTION, position: 4, count: 4, where: onPage }));
    for (const index of [2, 1, 0, 0]) {
      await p.keyboard.press('ArrowUp');
      await expect(dropIndicator(p)).toHaveCount(1);
      await expect(dropIndicator(p, { parent: 'root', index })).toBeVisible();
    }
    await expect(politeRegion(p)).toHaveText(en('editor.dnd.move', { block: SECTION, position: 1, count: 4, where: onPage }));
    await p.keyboard.press('Escape');
    await expect(politeRegion(p)).toHaveText(en('editor.dnd.cancel', { block: SECTION, position: 4, count: 4, where: onPage }));
    await expect(handleOf(p, SEC)).toBeFocused();
  });

  await test.step('a Column stays inside its Columns block', async () => {
    await focusHandle(p, CA);
    await p.keyboard.press('Space');
    await expect(politeRegion(p)).toHaveText(en('editor.dnd.lift', { block: COLUMN, position: 1, count: 2, where: inParent(COLUMNS) }));
    for (let i = 0; i < 3; i++) {
      await p.keyboard.press('ArrowDown');
      await expect(dropIndicator(p)).toHaveCount(1);
      await expect(dropIndicator(p, { parent: COLS, index: 2 })).toBeVisible();
    }
    await expect(politeRegion(p)).toHaveText(en('editor.dnd.move', { block: COLUMN, position: 2, count: 2, where: inParent(COLUMNS) }));
    await p.keyboard.press('Escape');
    await expect(handleOf(p, CA)).toBeFocused();
  });

  await expectTree(p, treeOf(page().blocks));
  await expect(topButton(p, 'editor.topbar.undo')).toBeDisabled();
});

test('a full Columns block refuses a fifth column: the arrows pass it by, and under the pointer no line is drawn and the refusal is read', async ({
  page: p,
  seed,
}) => {
  const four = ['fa', 'fb', 'fc', 'fd'];
  const three = ['ta', 'tb', 'tc'];
  const full = doc(
    paragraph('top', 'Above the columns.'),
    columns('four', four.map((n) => column(n, n === 'fb' ? [paragraph(`p${n}`, 'Two lines'), paragraph(`q${n}`, 'of text.')] : [paragraph(`p${n}`, n)]))),
    columns('three', three.map((n) => column(n, [paragraph(`p${n}`, n)]))),
  );
  await seedAndOpen(p, seed, 'Full columns', full);
  const [FOUR, THREE, TA] = [bid('four'), bid('three'), bid('ta')];

  await test.step('the keyboard path stays in the three-column block', async () => {
    await focusHandle(p, TA);
    await p.keyboard.press('Space');
    await expect(politeRegion(p)).toHaveText(en('editor.dnd.lift', { block: COLUMN, position: 1, count: 3, where: inParent(COLUMNS) }));
    for (let i = 0; i < 3; i++) {
      await p.keyboard.press('ArrowUp');
      await expect(dropIndicator(p, { parent: THREE, index: 0 })).toBeVisible();
    }
    for (const index of [2, 3, 3]) {
      await p.keyboard.press('ArrowDown');
      await expect(dropIndicator(p)).toHaveCount(1);
      await expect(dropIndicator(p, { parent: THREE, index })).toBeVisible();
    }
    await p.keyboard.press('Escape');
    await expect(politeRegion(p)).toHaveText(en('editor.dnd.cancel', { block: COLUMN, position: 1, count: 3, where: inParent(COLUMNS) }));
    await expect(handleOf(p, TA)).toBeFocused();
  });

  const cursor = () => p.evaluate(() => getComputedStyle(document.documentElement).cursor);

  await test.step('between two columns of the full block: refused because it is full', async () => {
    // The gap between the first and second column, halfway down the block: the Columns block itself is under the
    // pointer, well away from its own edges.
    const a = (await canvasBlock(p, bid('fa')).boundingBox())!;
    const b = (await canvasBlock(p, bid('fb')).boundingBox())!;
    const box = (await canvasBlock(p, FOUR).boundingBox())!;
    expect(b.x - (a.x + a.width)).toBeGreaterThan(4);
    const gap = { x: (a.x + a.width + b.x) / 2, y: box.y + box.height / 2 };
    await dragBlock(p, TA, gap, 'refused', {
      whileOver: async () => {
        await expect(politeRegion(p)).toHaveText(en('editor.dnd.refused', { block: COLUMN, parent: COLUMNS }));
        await expect.poll(cursor).toBe('not-allowed');
      },
    });
    await expect(politeRegion(p)).toHaveText(en('editor.dnd.cancel', { block: COLUMN, position: 1, count: 3, where: inParent(COLUMNS) }));
  });

  await test.step('inside a column of the full block: refused because a column takes no column', async () => {
    await dragBlock(p, TA, canvasBlock(p, bid('pfc')), 'refused', {
      whileOver: async () => {
        await expect(politeRegion(p)).toHaveText(en('editor.dnd.refused', { block: COLUMN, parent: en('editor.dnd.column', { columns: COLUMNS, position: 3 }) }));
        await expect.poll(cursor).toBe('not-allowed');
      },
    });
  });

  await expectTree(p, treeOf(full.blocks));
  await expect.poll(cursor).not.toBe('not-allowed');
  await expect(topButton(p, 'editor.topbar.undo')).toBeDisabled();
});

test('a list view row takes the same keyboard path', async ({ page: p, seed }) => {
  await seedAndOpen(p, seed, 'List view keys', page());
  await openListView(p);
  const row = rowOf(p, TWO);
  await row.focus();
  await expect(row).toBeFocused();

  await p.keyboard.press('Space');
  await expect(politeRegion(p)).toHaveText(en('editor.dnd.lift', { block: PARAGRAPH, position: 3, count: 4, where: onPage }));
  await p.keyboard.press('ArrowDown');
  await expect(dropIndicator(p, { parent: SEC, index: 0, surface: 'list' })).toBeVisible();
  await expect(politeRegion(p)).toHaveText(en('editor.dnd.move', { block: PARAGRAPH, position: 1, count: 2, where: inParent(SECTION) }));
  await p.keyboard.press('Space');

  await expect(politeRegion(p)).toHaveText(en('editor.dnd.drop', { block: PARAGRAPH, position: 1, count: 2, where: inParent(SECTION) }));
  await expectTree(p, [ONE, [COLS, [[CA, [INCA]], [CB, [INCB]]]], [SEC, [TWO, INSEC]]]);
  await expect(rowOf(p, TWO)).toBeFocused();
});
