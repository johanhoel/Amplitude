// Autosave, the local copy and the restore prompt (PLAN 12.10, 12.14 `autosave-restore`, 18.4): the server
// autosave writes the autosave row and leaves a published page alone; a tab killed before its changes reached
// the server leaves a local copy that the editor offers on the next open, and Restore brings the text back; a
// server autosave newer than the post is offered the same way; the copy Load theirs keeps is offered although
// newer saves are on the server; Discard drops the copy for good.
import type { Browser, Page } from '@playwright/test';
import { storageStateFor } from '../helpers/api.js';
import { bid, doc, getPost, paragraph, plain } from '../helpers/content.js';
import { canvasBlock } from '../helpers/dnd.js';
import { editText, expect, openEditor, saveNow, test, topButton, typeText } from '../helpers/editor.js';
import { en } from '../helpers/i18n.js';
import type { DemoServer } from '../helpers/server.js';

const isAutosave = (method: string, url: string) => method === 'PUT' && /\/api\/v1\/posts\/\d+\/autosave$/.test(url);

/** The local copies the editor keeps in this browser context. */
function localCopies(page: Page): Promise<Record<string, string>> {
  return page.evaluate(() => {
    const out: Record<string, string> = {};
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i) ?? '';
      if (key.startsWith('folio:draft:')) out[key] = localStorage.getItem(key) ?? '';
    }
    return out;
  });
}

function restoreDialog(page: Page) {
  return page.getByRole('dialog', { name: en('editor.restore.title') });
}

test('the server autosave keeps the typing in the autosave row and leaves the published page as it was', async ({ page, seed, admin }) => {
  const post = await seed({ title: 'Autosave', doc: doc(paragraph('text', 'Published words.')), status: 'published' });
  await openEditor(page, post.id, { blocks: 1 });
  const autosave = page.waitForResponse((r) => isAutosave(r.request().method(), r.url()), { timeout: 20_000 });

  await editText(page, bid('text'));
  await typeText(page, ' Typed later.');

  // About 5 s after the typing stops (12.10).
  expect((await autosave).status()).toBe(204);
  const saved = await getPost(admin, post.id);
  expect(plain(saved.doc.blocks[0]?.attrs['text'])).toBe('Published words.');
  expect(JSON.stringify(saved.autosave)).toContain('Published words. Typed later.');
  await expect(page.locator('[data-fo-save-status]')).toContainText(en('editor.topbar.saved', { time: '' }).trim());
});

test('a tab killed before the save leaves a local copy, and Restore brings it back', async ({ page, context, seed, admin }) => {
  const post = await seed({ title: 'Killed tab', doc: doc(paragraph('text', 'Saved words.')) });
  // The server is out of reach, so only the local copy (written every second while dirty) holds the change.
  await page.route('**/api/v1/posts/*/autosave', (route) => route.abort('internetdisconnected'));
  await openEditor(page, post.id, { blocks: 1 });

  await editText(page, bid('text'));
  await typeText(page, ' Only in this browser.');
  await expect.poll(async () => Object.values(await localCopies(page)).join('')).toContain('Only in this browser.');
  expect(Object.keys(await localCopies(page))).toEqual([expect.stringMatching(new RegExp(`^folio:draft:${post.id}:\\d+$`))]);

  await page.close({ runBeforeUnload: false });
  const reopened = await context.newPage();
  await openEditor(reopened, post.id);

  const dialog = restoreDialog(reopened);
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText(en('editor.restore.from_local'));
  await dialog.getByRole('button', { name: en('editor.restore.restore'), exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(canvasBlock(reopened, bid('text'))).toHaveText('Saved words. Only in this browser.');

  await saveNow(reopened);
  expect(plain((await getPost(admin, post.id)).doc.blocks[0]?.attrs['text'])).toBe('Saved words. Only in this browser.');
  expect(await localCopies(reopened)).toEqual({});
});

test('a server autosave newer than the post is offered after a reload', async ({ page, seed, admin }) => {
  const post = await seed({ title: 'Server autosave', doc: doc(paragraph('text', 'Draft words.')) });
  await openEditor(page, post.id, { blocks: 1 });
  const autosave = page.waitForResponse((r) => isAutosave(r.request().method(), r.url()), { timeout: 20_000 });

  await editText(page, bid('text'));
  await typeText(page, ' Autosaved.');
  expect((await autosave).status()).toBe(204);
  // A successful autosave removes the local copy (12.10).
  await expect.poll(() => localCopies(page)).toEqual({});

  await page.reload();
  const dialog = restoreDialog(page);
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText(en('editor.restore.from_server'));
  await dialog.getByRole('button', { name: en('editor.restore.restore'), exact: true }).click();
  await expect(canvasBlock(page, bid('text'))).toHaveText('Draft words. Autosaved.');
  expect(plain((await getPost(admin, post.id)).doc.blocks[0]?.attrs['text'])).toBe('Draft words.');
});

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

test('the copy Load theirs keeps is offered on the next open, though a newer autosave is on the server', async ({ page, context, browser, folio, seed, admin }) => {
  const post = await seed({ title: 'Kept after a conflict', doc: doc(paragraph('text', 'Opening hours.')) });
  const elin = await secondPerson(browser, folio);
  await openEditor(page, post.id, { blocks: 1 });
  await openEditor(elin, post.id, { blocks: 1 });
  expect(await appendAndSave(elin, ' From Elin.')).toBe(200);
  await elin.context().close();
  expect(await appendAndSave(page, ' From Astrid.')).toBe(409);

  const conflict = page.getByRole('dialog', { name: en('editor.conflict.title') });
  await conflict.getByRole('button', { name: en('editor.conflict.load_theirs'), exact: true }).click();
  await expect(conflict).toHaveCount(0);
  await expect(canvasBlock(page, bid('text'))).toHaveText('Opening hours. From Elin.');
  expect(Object.values(await localCopies(page)).join('')).toContain('From Astrid.');

  // More typing after Load theirs: its autosave is newer than the kept copy.
  const autosave = page.waitForResponse((r) => isAutosave(r.request().method(), r.url()), { timeout: 20_000 });
  await editText(page, bid('text'));
  await typeText(page, ' Later.');
  expect((await autosave).status()).toBe(204);
  expect(Object.values(await localCopies(page)).join('')).toContain('From Astrid.');
  await page.close({ runBeforeUnload: false });

  const reopened = await context.newPage();
  await openEditor(reopened, post.id);
  const dialog = restoreDialog(reopened);
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText(en('editor.restore.from_local'));
  await dialog.getByRole('button', { name: en('editor.restore.restore'), exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(canvasBlock(reopened, bid('text'))).toHaveText('Opening hours. From Astrid.');
  expect(plain((await getPost(admin, post.id)).doc.blocks[0]?.attrs['text'])).toBe('Opening hours. From Elin.');
});

test('Discard drops the local copy, and the next open asks nothing', async ({ page, context, seed }) => {
  const post = await seed({ title: 'Discard', doc: doc(paragraph('text', 'Kept words.')) });
  await page.route('**/api/v1/posts/*/autosave', (route) => route.abort('internetdisconnected'));
  await openEditor(page, post.id, { blocks: 1 });
  await editText(page, bid('text'));
  await typeText(page, ' Thrown away.');
  await expect.poll(async () => Object.values(await localCopies(page)).join('')).toContain('Thrown away.');
  await page.close({ runBeforeUnload: false });

  const second = await context.newPage();
  await openEditor(second, post.id);
  const dialog = restoreDialog(second);
  await dialog.getByRole('button', { name: en('editor.restore.discard'), exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(canvasBlock(second, bid('text'))).toHaveText('Kept words.');
  expect(await localCopies(second)).toEqual({});

  await second.reload();
  await expect(second.locator('#fo-editor-title')).toBeVisible();
  await expect(canvasBlock(second, bid('text'))).toHaveText('Kept words.');
  await expect(restoreDialog(second)).toHaveCount(0);
});
