// The editor's drag helper (PLAN 12.7). dnd-kit needs real intermediate pointer moves, so `locator.dragTo()` is
// not used: press on the handle, move to the slot in 10 steps, wait for the drop indicator the editor draws for
// the expected parent and index, then release.
import { expect, type Locator, type Page } from '@playwright/test';

export interface DropSlot {
  /** `data-parent` of the indicator: the id of the container block, or `root`. */
  parent: string;
  /** `data-index` of the indicator: the position the block lands at inside that parent. */
  index: number;
}

/**
 * Drags `handle` to a point in `target` (default its centre; `at` is relative to the target's top left corner) and
 * drops it once `[data-drop-indicator]` shows `slot`.
 */
export async function dragTo(
  page: Page,
  handle: Locator,
  target: Locator,
  slot: DropSlot,
  at?: { x: number; y: number },
): Promise<void> {
  const from = await handle.boundingBox();
  const to = await target.boundingBox();
  if (!from) throw new Error('The drag handle is not visible');
  if (!to) throw new Error('The drop target is not visible');
  const x = to.x + (at ? at.x : to.width / 2);
  const y = to.y + (at ? at.y : to.height / 2);

  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(x, y, { steps: 10 });
  await expect(
    page.locator(`[data-drop-indicator][data-parent="${slot.parent}"][data-index="${slot.index}"]`),
  ).toBeVisible();
  await page.mouse.up();
}
