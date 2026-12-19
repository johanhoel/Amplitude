// The save conflict (PLAN 12.10, 12.14 `conflict`, 18.4): two people have the same page open in two browser
// contexts. The second save answers 409, and the dialog offers Load theirs (their version in the editor, yours
// kept as a local copy) and Overwrite (yours saved over theirs with the new version).
import type { Browser, Page } from '@playwright/test';
import { storageStateFor } from '../helpers/api.js';
import { bid, doc, getPost, paragraph, plain } from '../helpers/content.js';
import { canvasBlock } from '../helpers/dnd.js';
import { editText, expect, openEditor, test, topButton, typeText } from '../helpers/editor.js';
import { en } from '../helpers/i18n.js';
import type { DemoServer } from '../helpers/server.js';

/** A second person: the demo editor (Elin) in a browser context of her own. */
async function secondPerson(browser: Browser, folio: DemoServer): Promise<Page> {
  const context = await browser.newContext({ baseURL: folio.url, storageState: await storageStateFor(folio, 'editor') });
  return context.newPage();
}

async function appendAndSave(page: Page, words: string): Promise<number> {
  await editText(page, bid('text'));
  await typeText(page, words);
  const saved = page.waitForResponse((r) => r.request().method() === 'PATCH' && /\/api\/v1\/posts\/\d+$/.test(r.url()));
  await topButton(page, 'editor.topbar.save_draft').click();
  return (await saved).status();
}

function conflictDialog(page: Page) {
  return page.getByRole('dialog', { name: en('editor.conflict.title') });
}

test('the second save gets the conflict dialog, and Load theirs shows the first person\'s version', async ({ page, browser, folio, seed, admin }) => {
  const post = await seed({ title: 'Two editors', doc: doc(paragraph('text', 'Opening hours.')) });
  const elin = await secondPerson(browser, folio);
  await openEditor(page, post.id, { blocks: 1 });
  await openEditor(elin, post.id, { blocks: 1 });

  expect(await appendAndSave(elin, ' From Elin.')).toBe(200);
  expect(await appendAndSave(page, ' From Astrid.')).toBe(409);

  const dialog = conflictDialog(page);
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: en('editor.conflict.load_theirs'), exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(canvasBlock(page, bid('text'))).toHaveText('Opening hours. From Elin.');

  // The other version is kept in this browser as a local copy (12.10).
  const kept = await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('folio:draft:')).map((k) => localStorage.getItem(k) ?? ''));
  expect(kept.join('')).toContain('From Astrid.');
  expect(plain((await getPost(admin, post.id)).doc.blocks[0]?.attrs['text'])).toBe('Opening hours. From Elin.');
  await elin.context().close();
});

test('Overwrite saves the second version over the first', async ({ page, browser, folio, seed, admin }) => {
  const post = await seed({ title: 'Overwrite', doc: doc(paragraph('text', 'Menu.')) });
  const elin = await secondPerson(browser, folio);
  await openEditor(page, post.id, { blocks: 1 });
  await openEditor(elin, post.id, { blocks: 1 });

  expect(await appendAndSave(elin, ' Soup.')).toBe(200);
  const before = (await getPost(admin, post.id)).version;
  expect(await appendAndSave(page, ' Bread.')).toBe(409);

  const dialog = conflictDialog(page);
  const overwrite = page.waitForResponse((r) => r.request().method() === 'PATCH' && /\/api\/v1\/posts\/\d+$/.test(r.url()));
  await dialog.getByRole('button', { name: en('editor.conflict.overwrite'), exact: true }).click();
  const res = await overwrite;
  expect(res.status()).toBe(200);
  expect(res.request().headers()['if-match']).toBe(String(before));
  await expect(dialog).toHaveCount(0);

  const saved = await getPost(admin, post.id);
  expect(plain(saved.doc.blocks[0]?.attrs['text'])).toBe('Menu. Bread.');
  expect(saved.version).toBeGreaterThan(before);
  await elin.context().close();
});
