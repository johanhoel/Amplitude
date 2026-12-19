// Revisions with restore (PLAN 12.11, 12.14 `revisions`): each save keeps a revision; the Revisions screen shows
// the block diff of a revision against the one before it (changed words in <ins> and <del>, a moved block); and
// "Restore this revision" puts an older document back in the editor and saves it as a revision of its own.
import { bid, doc, getPost, listRevisions, paragraph, plain, savePost } from '../helpers/content.js';
import { canvasBlock } from '../helpers/dnd.js';
import { expect, expectOrder, test } from '../helpers/editor.js';
import { en } from '../helpers/i18n.js';

test('the diff of a save shows the changed words and the moved block, and an older revision can be restored', async ({ page, seed, admin }) => {
  const first = doc(paragraph('hours', 'We open at nine and close at five.'), paragraph('note', 'Closed on Mondays.'));
  const post = await seed({ title: 'Opening hours', doc: first });
  await savePost(admin, post, {
    doc: doc(paragraph('note', 'Closed on Mondays.'), paragraph('hours', 'We open at eight and close at six.')),
  });
  const revisions = await listRevisions(admin, post.id);
  expect(revisions.length).toBeGreaterThanOrEqual(2);

  await page.goto(`/admin/edit/${post.id}/revisions`);
  await expect(page.getByRole('heading', { level: 1, name: en('editor.revisions.heading', { title: 'Opening hours' }) })).toBeVisible();
  const list = page.getByRole('list', { name: en('editor.revisions.list') });
  await expect(list.getByRole('button')).toHaveCount(revisions.length);
  await expect(list.getByRole('button').first()).toHaveAttribute('aria-current', 'true');

  await test.step('the newest revision against the one before it', async () => {
    const diff = page.locator('[data-fo-diff]');
    await expect(diff.locator('ins')).toContainText(['eight', 'six']);
    await expect(diff.locator('del')).toContainText(['nine', 'five']);
    await expect(diff).toContainText(en('editor.diff.status_moved'));
  });

  await test.step('restore the oldest revision', async () => {
    await list.getByRole('button').last().click();
    await expect(list.getByRole('button').last()).toHaveAttribute('aria-current', 'true');
    const saved = page.waitForResponse((r) => r.request().method() === 'PATCH' && r.url().endsWith(`/api/v1/posts/${post.id}`));
    await page.getByRole('button', { name: en('editor.revisions.restore'), exact: true }).click();
    await page.waitForURL(new RegExp(`/admin/edit/${post.id}$`));
    expect((await saved).status()).toBe(200);
    // Focus lands in the restored document, not on the page body.
    await expect(page.getByRole('textbox', { name: en('editor.title.label') })).toBeFocused();
  });

  await expectOrder(page, [bid('hours'), bid('note')]);
  await expect(canvasBlock(page, bid('hours'))).toHaveText('We open at nine and close at five.');
  const now = await getPost(admin, post.id);
  expect(now.doc.blocks.map((b) => plain(b.attrs['text']))).toEqual(['We open at nine and close at five.', 'Closed on Mondays.']);
  const after = await listRevisions(admin, post.id);
  expect(after.length).toBe(revisions.length + 1);
  expect(after[0]?.reason).toBe('restore');
});
