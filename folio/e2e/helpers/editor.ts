// The editor specs' fixture and helpers (PLAN 12, 16.3). `test` is the worker's demo server (helpers/server.ts)
// with the browser signed in as the demo administrator and `admin`, an API session of the same account, for
// seeding and reading back content. An uncaught exception in the page fails the test.
import type { Role } from '@folio/shared/caps';
import { expect, type Locator, type Page } from '@playwright/test';
import { apiLoginAs, storageStateFor, type ApiSession } from './api.js';
import { createPost, type FolioDoc, type NewPost, type Post, type Tree } from './content.js';
import { canvasBlock } from './dnd.js';
import { en } from './i18n.js';
import { test as serverTest } from './server.js';

export { expect } from '@playwright/test';

interface EditorFixtures {
  /** The role the browser is signed in as; `test.use({role: 'author'})` changes it. */
  role: Role;
  /** An API session of the same demo account as the browser. */
  admin: ApiSession;
  /** Uncaught exceptions the page threw; checked after the test. */
  pageErrors: string[];
  /** Creates a page (or post) with this document through the API. */
  seed(input: NewPost): Promise<Post>;
}

export const test = serverTest.extend<EditorFixtures>({
  role: ['administrator', { option: true }],
  storageState: async ({ folio, role }, use) => {
    await use(await storageStateFor(folio, role));
  },
  admin: async ({ folio, role }, use) => {
    const session = await apiLoginAs(folio, role);
    await use(session);
    await session.api.dispose();
  },
  seed: async ({ admin }, use) => {
    await use((input) => createPost(admin, input));
  },
  pageErrors: [
    async ({ page }, use) => {
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(error.stack ?? error.message));
      await use(errors);
      expect(errors, 'uncaught exceptions in the page').toEqual([]);
    },
    { auto: true },
  ],
});

/** Delay between key presses: ProseMirror reads the selection on selectionchange, which no-delay typing outruns. */
export const KEY_DELAY = 25;

/** Opens /admin/edit/:id and waits until the title field and every block in the document are on the canvas. */
export async function openEditor(page: Page, id: number, opts: { blocks?: number } = {}): Promise<void> {
  await page.goto(`/admin/edit/${id}`);
  await expect(page.locator('#fo-editor-title')).toBeVisible();
  await expect(page.locator('[data-fo-canvas]')).toBeVisible();
  if (opts.blocks !== undefined) await expect(page.locator('[data-fo-canvas] [data-block-id]')).toHaveCount(opts.blocks);
}

/** Seeds a page and opens it in the editor. */
export async function seedAndOpen(page: Page, seed: (input: NewPost) => Promise<Post>, title: string, doc: FolioDoc): Promise<Post> {
  const post = await seed({ title, doc });
  await openEditor(page, post.id, { blocks: countBlocks(doc.blocks) });
  return post;
}

function countBlocks(blocks: FolioDoc['blocks']): number {
  return blocks.reduce((n, b) => n + 1 + countBlocks(b.inner ?? []), 0);
}

/** The editor's top bar toolbar. */
export function topBar(page: Page): Locator {
  return page.getByRole('toolbar', { name: en('editor.topbar.tools') });
}

/** A top bar button by its message key, such as `editor.topbar.undo`. */
export function topButton(page: Page, key: string): Locator {
  return page.locator('[data-fo-top-bar]').getByRole('button', { name: en(key), exact: true });
}

/** The tree of blocks on the canvas, read from the nesting of `[data-block-id]`, as `treeOf` gives it. */
export async function canvasTree(page: Page): Promise<Tree> {
  return page.locator('[data-fo-canvas]').evaluate((canvas) => {
    type T = (string | [string, T])[];
    const containers = new Set(['fo-columns', 'fo-column', 'fo-group', 'fo-section', 'fo-buttons', 'fo-cover', 'fo-gallery', 'fo-quote']);
    const walk = (el: Element): T => {
      const out: T = [];
      for (const child of Array.from(el.children)) {
        const id = (child as HTMLElement).dataset['blockId'];
        if (id === undefined) {
          out.push(...walk(child));
          continue;
        }
        const isContainer = Array.from(child.classList).some((c) => containers.has(c)) || child.querySelector('[data-block-id]') !== null;
        out.push(isContainer ? [id, walk(child)] : id);
      }
      return out;
    };
    return walk(canvas);
  });
}

/** The ids of the blocks on the canvas in document order. */
export async function canvasOrder(page: Page): Promise<string[]> {
  return page.locator('[data-fo-canvas] [data-block-id]').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset['blockId'] ?? ''));
}

/** Waits until the canvas has exactly one block more than `before`, and returns its id. */
export async function newBlockId(page: Page, before: string[]): Promise<string> {
  let fresh: string[] = [];
  await expect
    .poll(async () => {
      fresh = (await canvasOrder(page)).filter((id) => !before.includes(id));
      return fresh.length;
    })
    .toBe(1);
  return fresh[0] as string;
}

/** Waits until the canvas holds `tree` (the editor renders after the action, so the check polls). */
export async function expectTree(page: Page, tree: Tree): Promise<void> {
  await expect.poll(() => canvasTree(page)).toEqual(tree);
}

/** Waits until the canvas blocks are in this document order. */
export async function expectOrder(page: Page, ids: string[]): Promise<void> {
  await expect.poll(() => canvasOrder(page)).toEqual(ids);
}

/** The text of the polite live region (13.11). */
export function politeRegion(page: Page): Locator {
  return page.locator('[data-live="polite"]');
}

/**
 * Starts typing in a block's text: clicks near the end of its text, then puts the caret at the end with
 * Ctrl+End (Home and End do not move the caret in headless Chromium, W9 note).
 */
export async function editText(page: Page, id: string, where: 'end' | 'start' = 'end'): Promise<Locator> {
  const block = canvasBlock(page, id);
  await block.scrollIntoViewIfNeeded();
  const box = await block.boundingBox();
  if (box === null) throw new Error(`Block ${id} is not visible`);
  await block.click({ position: { x: where === 'end' ? Math.max(2, box.width - 4) : 2, y: Math.min(box.height / 2, 12) } });
  const live = canvasBlock(page, id).locator('[contenteditable="true"]').or(page.locator(`[data-fo-canvas] [data-block-id="${id}"][contenteditable="true"]`));
  await expect(live.first()).toBeVisible();
  await expect(live.first()).toBeFocused();
  await page.keyboard.press(where === 'end' ? 'ControlOrMeta+End' : 'ControlOrMeta+Home');
  return live.first();
}

/** Types like a person: one key at a time with a short delay. */
export async function typeText(page: Page, value: string): Promise<void> {
  await page.keyboard.type(value, { delay: KEY_DELAY });
}

/** Clicks Save draft (or Update for a published post) and waits until the save has reached the server. */
export async function saveNow(page: Page): Promise<void> {
  const button = topButton(page, 'editor.topbar.save_draft').or(topButton(page, 'editor.topbar.update'));
  const saved = page.waitForResponse((r) => r.request().method() === 'PATCH' && /\/api\/v1\/posts\/\d+$/.test(r.url()));
  await button.first().click();
  const res = await saved;
  expect(res.status(), `the save answered ${res.status()}`).toBe(200);
  await expect(page.locator('[data-fo-save-status]')).not.toHaveAttribute('data-fo-save-status', 'save');
}

/** Selects a block by focusing it, as Tab or a click on its edge does (12.4). */
export async function selectBlock(page: Page, id: string): Promise<void> {
  await canvasBlock(page, id).focus();
  await expect(canvasBlock(page, id)).toBeFocused();
}
