// Inserting by drag from the block library (PLAN 12.7, 12.14 `insert-drag`): a library item dragged onto the
// page, into a column and into a group lands at the slot the drop line showed, as one history step, selected.
import { bid, column, columns, doc, getPost, group, paragraph, treeOf } from '../helpers/content.js';
import { canvasBlock, dragFromLibrary } from '../helpers/dnd.js';
import { canvasOrder, expect, expectOrder, expectTree, newBlockId, politeRegion, saveNow, seedAndOpen, test, topButton } from '../helpers/editor.js';
import { en } from '../helpers/i18n.js';

test('a heading dragged from the library onto the page lands between two paragraphs', async ({ page, seed, admin }) => {
  const post = await seedAndOpen(page, seed, 'Insert on the page', doc(paragraph('first', 'First paragraph.'), paragraph('second', 'Second paragraph.')));
  const before = await canvasOrder(page);

  await dragFromLibrary(page, 'core/heading', canvasBlock(page, bid('first')), { parent: 'root', index: 1, surface: 'canvas', axis: 'vertical' }, { at: 'bottom' });

  const heading = await newBlockId(page, before);
  const after = [bid('first'), heading, bid('second')];
  await expectOrder(page, after);
  await expect(canvasBlock(page, heading)).toHaveClass(/\bfo-heading\b/);
  await expect(politeRegion(page)).toHaveText(
    en('editor.dnd.drop', { block: en('blocks.heading.title'), position: 2, count: 3, where: en('editor.dnd.where_root') }),
  );

  await test.step('one undo takes the insert back', async () => {
    await topButton(page, 'editor.topbar.undo').click();
    await expectOrder(page, before);
    await topButton(page, 'editor.topbar.redo').click();
    await expectOrder(page, after);
  });

  await test.step('the save keeps it', async () => {
    await saveNow(page);
    const saved = await getPost(admin, post.id);
    expect(treeOf(saved.doc.blocks)).toEqual([bid('first'), heading, bid('second')]);
    expect(saved.doc.blocks[1]?.type).toBe('core/heading');
  });
});

test('a paragraph dragged from the library into an empty column fills it', async ({ page, seed }) => {
  await seedAndOpen(
    page,
    seed,
    'Insert into a column',
    doc(columns('cols', [column('colone', [paragraph('left', 'Left column.')]), column('coltwo')])),
  );
  const before = await canvasOrder(page);

  await dragFromLibrary(page, 'core/paragraph', page.locator(`[data-fo-empty="${bid('coltwo')}"]`), { parent: bid('coltwo'), index: 0, surface: 'canvas' });

  const fresh = await newBlockId(page, before);
  await expectTree(page, [[bid('cols'), [[bid('colone'), [bid('left')]], [bid('coltwo'), [fresh]]]]]);
  await expect(page.locator(`[data-fo-empty="${bid('coltwo')}"]`)).toHaveCount(0);
});

test('a heading dragged from the library into a group lands between its children', async ({ page, seed }) => {
  await seedAndOpen(
    page,
    seed,
    'Insert into a group',
    doc(paragraph('before', 'Before the group.'), group('box', [paragraph('inone', 'Inside, one.'), paragraph('intwo', 'Inside, two.')])),
  );
  const before = await canvasOrder(page);

  await dragFromLibrary(page, 'core/heading', canvasBlock(page, bid('intwo')), { parent: bid('box'), index: 1, surface: 'canvas' }, { at: 'top' });

  const fresh = await newBlockId(page, before);
  await expectTree(page, [bid('before'), [bid('box'), [bid('inone'), fresh, bid('intwo')]]]);
  await expect(canvasBlock(page, fresh)).toBeFocused();
});
