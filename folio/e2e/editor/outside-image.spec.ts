// Images come from the media library only (PLAN 4.5). An image block saved with an outside address before that rule
// (`externalUrl`, which the API now refuses, so the spec writes it into the database) opens with a notice instead of
// the picture, loads nothing from that address, and takes a library image through Replace; the save then goes
// through with the address cleared.
import { bid, doc, getPost, paragraph, type Block } from '../helpers/content.js';
import { writeSavedDoc } from '../helpers/database.js';
import { canvasBlock } from '../helpers/dnd.js';
import { expect, openEditor, saveNow, test } from '../helpers/editor.js';
import { en } from '../helpers/i18n.js';

const OUTSIDE = 'https://images.example.com/old-shop-front.jpg';

test('an image saved with an outside address shows a notice, and Replace takes a library image', async ({ page, seed, admin, folio }) => {
  const intro = paragraph('outintro', 'The shop front before the new sign went up.');
  const image: Block = { id: bid('outimage'), type: 'core/image', attrs: { alt: 'The old shop front' } };
  const post = await seed({ title: 'Our old sign', doc: doc(intro, image) });
  writeSavedDoc(folio, post.id, doc(intro, { ...image, attrs: { ...image.attrs, externalUrl: OUTSIDE } }));

  const outside: string[] = [];
  page.on('request', (request) => {
    if (request.url().startsWith('https://images.example.com/')) outside.push(request.url());
  });
  await openEditor(page, post.id, { blocks: 2 });

  const block = canvasBlock(page, image.id);
  await expect(block.getByText(en('blocks.image.external'), { exact: true })).toBeVisible();
  await expect(block.locator('img')).toHaveCount(0);
  await expect(block.getByRole('button', { name: en('blocks.image.remove'), exact: true })).toBeVisible();

  await block.getByRole('button', { name: en('blocks.image.replace'), exact: true }).click();
  const dialog = page.getByRole('dialog', { name: en('media.picker.title_for', { field: en('blocks.image.title') }) });
  await expect(dialog).toBeVisible();
  // The radio button sits under its thumbnail, so the click goes to the label, as a person's does.
  await dialog.locator('label', { hasText: 'The bank in autumn' }).click();
  await dialog.getByRole('button', { name: en('media.picker.select'), exact: true }).click();
  await expect(dialog).toHaveCount(0);

  const img = block.locator('img');
  await expect(img).toHaveAttribute('src', /^\/uploads\//);
  await expect(block.getByText(en('blocks.image.external'), { exact: true })).toHaveCount(0);

  await saveNow(page);
  const saved = (await getPost(admin, post.id)).doc.blocks[1] as Block;
  expect(saved.attrs['externalUrl']).toBe('');
  expect(saved.attrs['mediaId']).toEqual(expect.any(Number));
  expect(saved.attrs['alt']).toBe('The old shop front');
  expect(outside, 'requests to the outside address').toEqual([]);
});
