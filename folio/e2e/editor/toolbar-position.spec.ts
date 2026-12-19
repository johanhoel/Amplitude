// The block toolbar stands on its block's top left corner (12.8) from the first frame it shows, with reduced motion
// on too. The admin's reduced-motion rule used to turn every style change into a 0.01 ms transition, so the
// toolbar's first frame came out at the edge of the canvas, and a click or a screenshot taken then missed it.
import type { Page } from '@playwright/test';
import { bid, doc, paragraph } from '../helpers/content.js';
import { expect, seedAndOpen, selectBlock, test, topButton } from '../helpers/editor.js';

test.use({ contextOptions: { reducedMotion: 'reduce' } });

const FRAMES = 10;

interface FrameLog {
  __foToolbarFrames: number[];
}

/** From now on, records how far the toolbar's left edge is from block `id`'s left edge in each of the next frames that show it. */
async function recordFrames(page: Page, id: string): Promise<void> {
  await page.evaluate(
    ([blockId, count]) => {
      const frames: number[] = [];
      (window as unknown as FrameLog).__foToolbarFrames = frames;
      const tick = () => {
        const toolbar = document.querySelector('[data-fo-block-toolbar]');
        const block = document.querySelector(`[data-fo-canvas] [data-block-id="${blockId}"]`);
        if (toolbar !== null && block !== null) frames.push(toolbar.getBoundingClientRect().left - block.getBoundingClientRect().left);
        if (frames.length < count) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    },
    [id, FRAMES] as const,
  );
}

async function recordedFrames(page: Page): Promise<number[]> {
  const frames = () => page.evaluate(() => (window as unknown as FrameLog).__foToolbarFrames);
  await expect.poll(async () => (await frames()).length).toBe(FRAMES);
  return frames();
}

/** The toolbar's left edge minus the left edge of block `id`, now. */
function offsetFrom(page: Page, id: string): Promise<number> {
  return page.evaluate((blockId) => {
    const toolbar = document.querySelector('[data-fo-block-toolbar]');
    const block = document.querySelector(`[data-fo-canvas] [data-block-id="${blockId}"]`);
    if (toolbar === null || block === null) return Number.NaN;
    return toolbar.getBoundingClientRect().left - block.getBoundingClientRect().left;
  }, id);
}

test('the toolbar lines up with the selected block in every frame, with the inspector closed and open', async ({ page, seed }) => {
  await seedAndOpen(
    page,
    seed,
    'Opening hours',
    doc(
      paragraph('hoursone', 'We open at seven on weekdays.'),
      paragraph('hourstwo', 'On Saturdays the doors open at eight.'),
      paragraph('hoursthree', 'We close on Sundays.'),
    ),
  );
  const toggle = topButton(page, 'editor.topbar.settings');
  const offTarget = (frames: number[]) => frames.filter((dx) => Math.abs(dx) >= 1);

  await toggle.click();
  await expect(page.locator('#fo-inspector')).toHaveCount(0);
  await recordFrames(page, bid('hourstwo'));
  await selectBlock(page, bid('hourstwo'));
  expect(offTarget(await recordedFrames(page)), 'frames with the toolbar away from the block, inspector closed').toEqual([]);

  // Opening the inspector narrows the canvas and moves the block; the toolbar follows it.
  await toggle.click();
  await expect(page.locator('#fo-inspector')).toBeVisible();
  await expect(page.locator('[data-fo-block-toolbar]')).toBeVisible();
  await expect.poll(async () => Math.abs(await offsetFrom(page, bid('hourstwo')))).toBeLessThan(1);

  await recordFrames(page, bid('hoursthree'));
  await selectBlock(page, bid('hoursthree'));
  expect(offTarget(await recordedFrames(page)), 'frames with the toolbar away from the block, inspector open').toEqual([]);
});
