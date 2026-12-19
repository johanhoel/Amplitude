// The editor's drag helpers (PLAN 12.7, 16.3). dnd-kit needs real intermediate pointer moves, so
// `locator.dragTo()` and synthetic drag events are not used: the mouse presses on the handle, moves to the slot in
// steps of real pointer events, waits for the drop line the editor draws for the expected slot, then lets go.
//
// The W9 contract these helpers read:
// - the drop line is `[data-drop-indicator]` with `data-parent` (a block id or `root`), `data-index`,
//   `data-surface` (`canvas` or `list`) and `data-axis` (`vertical` or `horizontal`, the axis of the container's
//   children); a refused slot draws no line;
// - the chip under the pointer is `[data-drag-chip]`;
// - canvas handles are `[data-fo-handle=<id>]`, list view rows `[data-fo-row=<id>]`, library items
//   `[data-fo-inserter-item=<type>]` and media library items `[data-fo-inserter-media=<id>]`.
//
// Files from the desktop are the one exception: Playwright cannot start a native drag from outside the browser, so
// `dropFiles` sends the dragenter, dragover and drop events a desktop drag sends, with real File objects.
import { expect, type Locator, type Page } from '@playwright/test';
import { en } from './i18n.js';

export interface DropSlot {
  /** `data-parent` of the indicator: the id of the container block, or `root`. */
  parent: string;
  /** `data-index` of the indicator: the position the block lands at inside that parent. */
  index: number;
  /** `data-surface`; default any. */
  surface?: 'canvas' | 'list';
  /** `data-axis`; default any. */
  axis?: 'vertical' | 'horizontal';
}

export interface Point {
  x: number;
  y: number;
}

/** Pointer moves between the press and the slot (12.7 asks for 10). */
export const DRAG_STEPS = 10;

/** The drop line, optionally for one slot. */
export function dropIndicator(page: Page, slot?: Partial<DropSlot>): Locator {
  let selector = '[data-drop-indicator]';
  if (slot?.parent !== undefined) selector += `[data-parent="${slot.parent}"]`;
  if (slot?.index !== undefined) selector += `[data-index="${slot.index}"]`;
  if (slot?.surface !== undefined) selector += `[data-surface="${slot.surface}"]`;
  if (slot?.axis !== undefined) selector += `[data-axis="${slot.axis}"]`;
  return page.locator(selector);
}

/** The chip that follows the pointer during a drag. */
export function dragChip(page: Page): Locator {
  return page.locator('[data-drag-chip]');
}

/** The canvas element of a block. */
export function canvasBlock(page: Page, id: string): Locator {
  return page.locator(`[data-fo-canvas] [data-block-id="${id}"]`);
}

/** A block's six-dot drag handle (in its hover chrome or its toolbar). */
export function handleOf(page: Page, id: string): Locator {
  return page.locator(`[data-fo-handle="${id}"]`);
}

/** A list view row: the treeitem, which is its label line and owns the group of its children's rows. */
export function rowOf(page: Page, id: string): Locator {
  return page.locator(`[data-fo-row="${id}"]`);
}

/** The visible part of a list view row (its label line, without the rows of its children): the treeitem itself. */
export function rowLine(page: Page, id: string): Locator {
  return rowOf(page, id);
}

function isPoint(value: Locator | Point): value is Point {
  return typeof (value as Point).x === 'number' && typeof (value as Point).y === 'number';
}

async function centerOf(locator: Locator, what: string): Promise<Point & { box: { x: number; y: number; width: number; height: number } }> {
  await locator.scrollIntoViewIfNeeded();
  const box = await locator.boundingBox();
  if (box === null) throw new Error(`${what} is not visible`);
  return { x: box.x + box.width / 2, y: box.y + box.height / 2, box };
}

/** A point inside `target`: `at` is relative to its top left corner, `{x, y}` in px, or the center. */
export async function pointIn(target: Locator, at?: Point | 'top' | 'bottom' | 'start' | 'end'): Promise<Point> {
  const { x, y, box } = await centerOf(target, 'The drop target');
  if (at === undefined) return { x, y };
  // Close to an edge, but more than the 12 px edge zone of a container away from the outer edge (12.7).
  const inset = (size: number) => Math.min(Math.max(4, size / 4), size / 2);
  switch (at) {
    case 'top':
      return { x, y: box.y + inset(box.height) };
    case 'bottom':
      return { x, y: box.y + box.height - inset(box.height) };
    case 'start':
      return { x: box.x + inset(box.width), y };
    case 'end':
      return { x: box.x + box.width - inset(box.width), y };
    default:
      return { x: box.x + at.x, y: box.y + at.y };
  }
}

/**
 * Scrolls `target` to the middle of each scroller around it. While the pointer rests in the top or bottom fifth of a
 * scroller, dnd-kit scrolls it by itself (12.7). The block under a resting pointer then slides away, and the drop
 * lands one slot off. In the middle, the pointer stays out of those bands. A target at the end of the page stops as
 * close to the middle as its scroller allows.
 */
async function centerInScroller(target: Locator): Promise<void> {
  await target.evaluate((el) => el.scrollIntoView({ block: 'center', inline: 'nearest' }));
}

export interface DragOptions {
  /** Where in the target to aim. Default its center. */
  at?: Point | 'top' | 'bottom' | 'start' | 'end';
  /** Pointer moves on the way. Default 10. */
  steps?: number;
  /** Runs while the pointer rests on the target, before the drop or the cancel (to check the live region). */
  whileOver?: () => Promise<void>;
}

/**
 * Presses on `from`, moves to `to` in steps, then checks the drop line: with a `slot` it waits for that line and
 * lets go; with `'refused'` it checks that no line is drawn and cancels with Escape before letting go.
 */
export async function pointerDrag(page: Page, from: Locator, to: Locator | Point, slot: DropSlot | 'refused', opts: DragOptions = {}): Promise<void> {
  const start = await centerOf(from, 'The drag handle');
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  // A first small move passes the 6 px activation distance (12.7), so the drag starts at the handle.
  await page.mouse.move(start.x + 4, start.y + 8, { steps: 2 });
  await expect(dragChip(page)).toBeVisible();
  if (!isPoint(to)) await centerInScroller(to);
  const end = isPoint(to) ? to : await pointIn(to, opts.at);
  await page.mouse.move(end.x, end.y, { steps: opts.steps ?? DRAG_STEPS });
  if (slot === 'refused') {
    await expect(dropIndicator(page)).toHaveCount(0);
    await opts.whileOver?.();
    await page.keyboard.press('Escape');
    await page.mouse.up();
    await expect(dragChip(page)).toHaveCount(0);
    await waitForClicks(page);
    return;
  }
  try {
    await expect(dropIndicator(page, slot)).toBeVisible();
  } catch (error) {
    const shown = await dropIndicator(page).evaluateAll((els) =>
      els.map((e) => `${(e as HTMLElement).dataset['parent']}:${(e as HTMLElement).dataset['index']} (${(e as HTMLElement).dataset['surface']})`),
    );
    await page.keyboard.press('Escape');
    await page.mouse.up();
    throw new Error(`No drop line for ${slot.parent}:${slot.index}; the editor shows ${JSON.stringify(shown)}\n${String(error)}`);
  }
  await opts.whileOver?.();
  await page.mouse.up();
  await expect(dragChip(page)).toHaveCount(0);
  await waitForClicks(page);
}

/**
 * Waits until clicks reach the page again after a pointer drag. dnd-kit stops every click at the document for 50 ms
 * after the drop or the cancel, so that the click the release itself makes does not land on the page; on a busy page
 * that takes longer. A person needs more time than that to reach the next control, a test does not: a click on
 * Undo right after a drop was lost now and then. A probe element outside the app checks that its click gets through.
 */
export async function waitForClicks(page: Page): Promise<void> {
  await expect
    .poll(() =>
      page.evaluate(() => {
        const probe = document.createElement('span');
        let reached = false;
        probe.addEventListener('click', (event) => {
          reached = true;
          event.stopPropagation();
        });
        document.body.append(probe);
        probe.click();
        probe.remove();
        return reached;
      }),
    )
    .toBe(true);
}

/** The original helper: drags `handle` to `target` and drops once the line shows `slot`. */
export async function dragTo(page: Page, handle: Locator, target: Locator, slot: DropSlot, at?: Point): Promise<void> {
  await pointerDrag(page, handle, target, slot, at ? { at } : {});
}

/**
 * Shows a block's drag handle: focusing the block selects it, and the selected block's toolbar carries the handle
 * (12.8). Returns the handle.
 */
export async function revealHandle(page: Page, id: string): Promise<Locator> {
  const handle = handleOf(page, id);
  if (!(await handle.isVisible())) {
    await canvasBlock(page, id).focus();
    await expect(handle).toBeVisible();
  }
  return handle;
}

/** Drags a canvas block by its handle to `target` and drops it at `slot` (or checks that the slot is refused). */
export async function dragBlock(page: Page, id: string, target: Locator | Point, slot: DropSlot | 'refused', opts: DragOptions = {}): Promise<void> {
  const handle = await revealHandle(page, id);
  await pointerDrag(page, handle, target, slot, opts);
}

/** Opens the block library panel (the top bar's "Add block" toggle) when it is closed. */
export async function openLibrary(page: Page): Promise<Locator> {
  const toggle = page.getByRole('toolbar', { name: en('editor.topbar.tools') }).getByRole('button', { name: en('editor.topbar.inserter'), exact: true });
  if ((await toggle.getAttribute('aria-pressed')) !== 'true') await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  const panel = page.locator('#fo-inserter');
  await expect(panel).toBeVisible();
  return panel;
}

/** A library item of the Blocks tab. */
export function libraryItem(page: Page, type: string): Locator {
  return page.locator(`#fo-inserter [data-fo-inserter-item="${type}"]`);
}

/** Drags a block type from the library (`lib:<type>`) to `target` and drops it at `slot`. */
export async function dragFromLibrary(page: Page, type: string, target: Locator | Point, slot: DropSlot | 'refused', opts: DragOptions = {}): Promise<void> {
  await openLibrary(page);
  const item = libraryItem(page, type);
  await expect(item).toBeVisible();
  await pointerDrag(page, item, target, slot, opts);
}

/** Opens the list view when it is closed. */
export async function openListView(page: Page): Promise<void> {
  const toggle = page.getByRole('toolbar', { name: en('editor.topbar.tools') }).getByRole('button', { name: en('editor.topbar.list_view'), exact: true });
  if ((await toggle.getAttribute('aria-pressed')) !== 'true') await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('tree')).toBeVisible();
}

/**
 * Drags a list view row (`row:<id>`) onto another row and drops it at `slot`. `at` picks the part of the target
 * row: its top or bottom quarter for before or after, its center to go inside a container.
 */
export async function dragRow(page: Page, id: string, targetId: string, slot: DropSlot, at: 'top' | 'bottom' | Point = 'bottom'): Promise<void> {
  await openListView(page);
  await pointerDrag(page, rowLine(page, id), rowLine(page, targetId), { surface: 'list', ...slot }, { at });
}

/** A file to drop: its name, MIME type and bytes. */
export interface DropFile {
  name: string;
  mimeType: string;
  buffer: Buffer;
}

/**
 * Drops files from the desktop on `target` (at its center, or `at`). Sends dragenter and a few dragover events to
 * the element under that point, as a desktop drag does, waits for `expectSlot` (the drop line for an insert, or
 * nothing for a media placeholder), then sends the drop.
 */
export async function dropFiles(page: Page, target: Locator, files: DropFile[], opts: { at?: DragOptions['at']; expectSlot?: DropSlot | null } = {}): Promise<void> {
  const point = await pointIn(target, opts.at);
  const payload = files.map((f) => ({ name: f.name, type: f.mimeType, data: f.buffer.toString('base64') }));
  const transfer = await page.evaluateHandle((list) => {
    const dt = new DataTransfer();
    for (const f of list) {
      const bytes = Uint8Array.from(atob(f.data), (c) => c.charCodeAt(0));
      dt.items.add(new File([bytes], f.name, { type: f.type }));
    }
    return dt;
  }, payload);
  const send = (type: string, dx = 0, dy = 0) =>
    page.evaluate(
      ([kind, x, y, dt]) => {
        const el = document.elementFromPoint(x, y);
        if (el === null) throw new Error(`Nothing at ${x},${y} to drop on`);
        el.dispatchEvent(new DragEvent(kind, { bubbles: true, cancelable: true, composed: true, clientX: x, clientY: y, dataTransfer: dt }));
      },
      [type, point.x + dx, point.y + dy, transfer] as const,
    );
  await send('dragenter');
  for (let i = 0; i < 3; i++) await send('dragover', 0, i - 1);
  if (opts.expectSlot) await expect(dropIndicator(page, { surface: 'canvas', ...opts.expectSlot })).toBeVisible();
  else if (opts.expectSlot === null) await expect(dropIndicator(page)).toHaveCount(0);
  await send('dragover');
  await send('drop');
  await transfer.dispose();
}
