// Drag and drop between nested containers (PLAN 12.7, 12.14 `nested` and `nested-dnd`): a group in a column in a
// section; a paragraph dragged into the group, out of it into the section, into an empty column and into a row
// group whose children wrap; a section dropped over a column lands next to the columns block; a slot no
// container accepts shows no line and changes nothing.
import { bid, column, columns, doc, group, paragraph, section } from '../helpers/content.js';
import { canvasBlock, dragBlock, dragFromLibrary, dropIndicator, revealHandle } from '../helpers/dnd.js';
import { canvasOrder, canvasTree, expect, expectTree, newBlockId, politeRegion, seedAndOpen, test } from '../helpers/editor.js';
import { en } from '../helpers/i18n.js';

const nested = () =>
  doc(
    paragraph('loose', 'A paragraph on the page.'),
    section('sec', [
      paragraph('intro', 'Intro in the section.'),
      columns('cols', [
        column('cola', [group('grp', [paragraph('ging', 'Inside the group.'), paragraph('ging2', 'Inside the group, again.')]), paragraph('colatext', 'Under the group.')]),
        column('colb'),
      ]),
      paragraph('outro', 'Outro in the section.'),
    ]),
  );

const id = bid;

test('a paragraph goes into a group in a column in a section, then out into the section', async ({ page, seed }) => {
  await seedAndOpen(page, seed, 'Nested moves', nested());

  // The group has two paragraphs, so the slot between them is more than 12 px from the group's own edges, where
  // the pointer would belong to the column (12.7).
  await test.step('into the group, between its paragraphs', async () => {
    await dragBlock(page, id('loose'), canvasBlock(page, id('ging')), { parent: id('grp'), index: 1, surface: 'canvas', axis: 'vertical' }, { at: 'bottom' });
    await expectTree(page, [
      [
        id('sec'),
        [
          id('intro'),
          [id('cols'), [[id('cola'), [[id('grp'), [id('ging'), id('loose'), id('ging2')]], id('colatext')]], [id('colb'), []]]],
          id('outro'),
        ],
      ],
    ]);
    await expect(politeRegion(page)).toHaveText(
      en('editor.dnd.drop', { block: en('blocks.paragraph.title'), position: 2, count: 3, where: en('editor.dnd.where', { parent: en('blocks.group.title') }) }),
    );
  });

  await test.step('out of the group, into the section before its last paragraph', async () => {
    await dragBlock(page, id('loose'), canvasBlock(page, id('outro')), { parent: id('sec'), index: 2 }, { at: 'top' });
    await expectTree(page, [
      [
        id('sec'),
        [
          id('intro'),
          [id('cols'), [[id('cola'), [[id('grp'), [id('ging'), id('ging2')]], id('colatext')]], [id('colb'), []]]],
          id('loose'),
          id('outro'),
        ],
      ],
    ]);
  });
});

test('a paragraph dropped on an empty column becomes its only block', async ({ page, seed }) => {
  await seedAndOpen(page, seed, 'Into an empty column', nested());

  await dragBlock(page, id('intro'), page.locator(`[data-fo-empty="${id('colb')}"]`), { parent: id('colb'), index: 0 });

  await expect.poll(async () => (await canvasTree(page))[1]).toEqual([
    id('sec'),
    [[id('cols'), [[id('cola'), [[id('grp'), [id('ging'), id('ging2')]], id('colatext')]], [id('colb'), [id('intro')]]]], id('outro')],
  ]);
  await expect(politeRegion(page)).toHaveText(
    en('editor.dnd.drop', {
      block: en('blocks.paragraph.title'),
      position: 1,
      count: 1,
      where: en('editor.dnd.where', { parent: en('editor.dnd.column', { columns: en('blocks.columns.title'), position: 2 }) }),
    }),
  );
});

test('a row group whose children wrap takes a block on the inline axis, on its second line', async ({ page, seed }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const words = ['Birch', 'Brook', 'Bread', 'Butter', 'Barley', 'Berries', 'Baskets', 'Benches', 'Bowls', 'Brushes', 'Buttons', 'Blankets'];
  await seedAndOpen(
    page,
    seed,
    'Into a wrapping row',
    doc(paragraph('mover', 'Moving.'), group('row', words.map((w) => paragraph(`w${w}`, `${w} and more ${w.toLowerCase()} on a shelf.`)), 'row')),
  );
  const tops = await Promise.all(words.map(async (w) => (await canvasBlock(page, id(`w${w}`)).boundingBox())?.y ?? 0));
  const firstOnSecondLine = tops.findIndex((top) => top > (tops[0] ?? 0) + 4);
  expect(firstOnSecondLine, 'the row wraps onto a second line').toBeGreaterThan(0);
  const target = words[firstOnSecondLine] as string;

  await dragBlock(page, id('mover'), canvasBlock(page, id(`w${target}`)), { parent: id('row'), index: firstOnSecondLine, axis: 'horizontal' }, { at: 'start' });

  await expect.poll(async () => (await canvasOrder(page)).slice(1)).toEqual([...words.slice(0, firstOnSecondLine).map((w) => id(`w${w}`)), id('mover'), ...words.slice(firstOnSecondLine).map((w) => id(`w${w}`))]);
});

test('a section dragged over a column lands after the columns block, since a column refuses it', async ({ page, seed }) => {
  await seedAndOpen(
    page,
    seed,
    'Section over a column',
    doc(columns('cols', [column('cola', [paragraph('left', 'Left.'), paragraph('left2', 'Left, again.')]), column('colb', [paragraph('right', 'Right.')])]), paragraph('after', 'After.')),
  );
  const before = await canvasOrder(page);

  // Aimed at the lower part of the columns block, over a column (with the library open the canvas is narrow, and
  // the columns may stack).
  await dragFromLibrary(page, 'core/section', canvasBlock(page, id('cols')), { parent: 'root', index: 1 }, { at: 'bottom' });

  const fresh = await newBlockId(page, before);
  await expect.poll(async () => (await canvasTree(page)).map((n) => (Array.isArray(n) ? n[0] : n))).toEqual([id('cols'), fresh, id('after')]);
});

test('a column dragged onto the page finds no slot: no line, the refusal is announced, nothing moves', async ({ page, seed }) => {
  await seedAndOpen(
    page,
    seed,
    'Refused slot',
    doc(paragraph('top', 'On the page.'), columns('cols', [column('cola', [paragraph('left', 'Left.')]), column('colb', [paragraph('right', 'Right.')])]), paragraph('bottom', 'Also on the page.')),
  );
  const before = await canvasTree(page);
  await revealHandle(page, id('cola'));

  await dragBlock(page, id('cola'), canvasBlock(page, id('top')), 'refused', {
    at: 'top',
    whileOver: async () => {
      await expect(politeRegion(page)).toHaveText(en('editor.dnd.refused', { block: en('blocks.column.title'), parent: en('editor.dnd.page') }));
      await expect(page.locator('html')).toHaveCSS('cursor', 'not-allowed');
    },
  });

  await expect(dropIndicator(page)).toHaveCount(0);
  await expectTree(page, before);
  await expect(politeRegion(page)).toHaveText(
    en('editor.dnd.cancel', {
      block: en('blocks.column.title'),
      position: 1,
      count: 2,
      where: en('editor.dnd.where', { parent: en('blocks.columns.title') }),
    }),
  );
});
