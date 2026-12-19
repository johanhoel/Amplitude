// Files dropped from the desktop (PLAN 12.4, 12.7, 12.14 `media-drop`): a JPEG dropped between two paragraphs
// becomes an image block at the slot the drop line showed, uploads with the post as attachTo and takes its
// mediaId; a JPEG dropped on an empty image block's placeholder fills that block instead of adding one.
import type { Page } from '@playwright/test';
import { bid, doc, getPost, paragraph, type Block } from '../helpers/content.js';
import { canvasBlock, dropFiles } from '../helpers/dnd.js';
import { canvasOrder, expect, expectOrder, newBlockId, saveNow, seedAndOpen, test } from '../helpers/editor.js';
import { jpeg } from '../helpers/files.js';

/** Waits until the image in `id` has loaded from /uploads/. */
async function expectUploadedImage(page: Page, id: string): Promise<void> {
  const img = canvasBlock(page, id).locator('img').first();
  await expect(img).toHaveAttribute('src', /\/uploads\//, { timeout: 20_000 });
  await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0)).toBe(true);
}

test('a JPEG dropped between two paragraphs becomes an uploaded image block there', async ({ page, seed, admin }) => {
  const post = await seedAndOpen(page, seed, 'Drop a file on the canvas', doc(paragraph('above', 'Above the photo.'), paragraph('below', 'Below the photo.')));
  const before = await canvasOrder(page);
  const uploads = page.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith('/api/v1/media'));

  await dropFiles(page, canvasBlock(page, bid('above')), [await jpeg({ name: 'harbor-morning.jpg' })], {
    at: 'bottom',
    expectSlot: { parent: 'root', index: 1 },
  });

  const image = await newBlockId(page, before);
  await expectOrder(page, [bid('above'), image, bid('below')]);
  const upload = await uploads;
  expect(upload.status()).toBe(201);
  const media = (await upload.json()) as { id: number };
  await expectUploadedImage(page, image);

  await saveNow(page);
  const saved = (await getPost(admin, post.id)).doc.blocks[1] as Block;
  expect(saved.type).toBe('core/image');
  expect(saved.attrs['mediaId']).toBe(media.id);
  const attached = (await (await admin.api.get(`/api/v1/media/${media.id}`)).json()) as { attachedPostId?: number | null };
  expect(attached.attachedPostId).toBe(post.id);
});

test('a JPEG dropped on an empty image block fills that block', async ({ page, seed, admin }) => {
  const empty: Block = { id: bid('photo'), type: 'core/image', attrs: {} };
  const post = await seedAndOpen(page, seed, 'Drop a file on a placeholder', doc(paragraph('intro', 'A photo goes here.'), empty));
  const placeholder = page.locator(`[data-fo-media-placeholder="${bid('photo')}"]`);
  await expect(placeholder).toBeVisible();

  // Over a media placeholder the drop fills the block, so no drop line is drawn.
  await dropFiles(page, placeholder, [await jpeg({ name: 'bread-shelf.jpg', color: '#8a5a3c' })], { expectSlot: null });

  await expectUploadedImage(page, bid('photo'));
  await expect(placeholder).toHaveCount(0);
  await expectOrder(page, [bid('intro'), bid('photo')]);

  await saveNow(page);
  const saved = (await getPost(admin, post.id)).doc.blocks;
  expect(saved.map((b) => b.id)).toEqual([bid('intro'), bid('photo')]);
  expect(saved[1]?.attrs['mediaId']).toEqual(expect.any(Number));
});
