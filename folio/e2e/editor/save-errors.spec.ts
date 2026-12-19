// A refused save outlines the failing block (PLAN 12.8, 18.4 acceptance "a 422 outlines the failing block"): the
// server answers 422 with the block's id, the block gets the error state and focus, and the error list at the top
// has a "Go to" button that brings focus back to it. The spec writes an image with an outside address straight into
// the database, since the API refuses one (4.5), and saves without fixing it.
import { bid, doc, paragraph, type Block } from '../helpers/content.js';
import { writeSavedDoc } from '../helpers/database.js';
import { canvasBlock } from '../helpers/dnd.js';
import { editText, expect, openEditor, test, topButton, typeText } from '../helpers/editor.js';
import { en } from '../helpers/i18n.js';

test('a 422 outlines the failing block, focuses it, and Go to brings focus back', async ({ page, seed, folio }) => {
  const intro = paragraph('errintro', 'Opening hours change in the summer.');
  const image: Block = { id: bid('errimage'), type: 'core/image', attrs: { alt: 'The shop door' } };
  const post = await seed({ title: 'Summer hours', doc: doc(intro, image) });
  writeSavedDoc(folio, post.id, doc(intro, { ...image, attrs: { ...image.attrs, externalUrl: 'https://images.example.com/door.jpg' } }));
  await openEditor(page, post.id, { blocks: 2 });

  await editText(page, intro.id);
  await typeText(page, ' We close at four.');
  const refused = page.waitForResponse((r) => r.request().method() === 'PATCH' && /\/api\/v1\/posts\/\d+$/.test(r.url()));
  await topButton(page, 'editor.topbar.save_draft').click();
  expect((await refused).status()).toBe(422);

  const block = canvasBlock(page, image.id);
  await expect(block).toHaveAttribute('data-invalid', 'true');
  await expect(block).toBeFocused();
  const outline = await block.evaluate((el) => getComputedStyle(el).outlineStyle);
  expect(outline).toBe('solid');
  await expect(canvasBlock(page, intro.id)).not.toHaveAttribute('data-invalid');

  // Focus elsewhere, then the error list's button goes back to the block.
  await page.getByRole('textbox', { name: en('editor.title.label') }).focus();
  await page.getByRole('button', { name: en('editor.save_errors.go_to', { block: en('blocks.image.title') }), exact: true }).click();
  await expect(block).toBeFocused();
  await expect(block).toHaveAttribute('data-invalid', 'true');
});
