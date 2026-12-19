// The editor's speed on a long page (PLAN 12.1, 12.14 `perf`): the 250-block fixture opens within 3 s, and typing
// and dragging in it stay within a latency budget. Latency is measured in the page from the input event to the
// end of the next frame (a requestAnimationFrame callback, then a task after it), so it includes the wait for
// the frame. Three runs in headless Chromium on the development container gave: open 284 to 413 ms; typing p95 17
// to 19 ms, max 36 ms; drag p95 17 to 19 ms, max 65 to 70 ms (the first move, when the drag starts). The budgets
// leave room for a slower CI runner, so they catch a regression (a re-render of every block per key, say) rather
// than noise. The measured numbers go into the report as annotations.
import type { Page } from '@playwright/test';
import { doc, heading, paragraphs, type Block } from '../helpers/content.js';
import { canvasBlock, dragBlock, pointIn, revealHandle } from '../helpers/dnd.js';
import { canvasOrder, editText, expect, expectOrder, test, typeText } from '../helpers/editor.js';

const BLOCKS = 250;
/** PLAN 12.1: the test fails when the 250-block page takes longer than this to open. */
const LOAD_BUDGET_MS = 3_000;
/** Key press to the end of the next frame. */
const TYPING_BUDGET = { p95: 50, max: 120 };
/** Pointer move during a drag to the end of the next frame. */
const DRAG_BUDGET = { p95: 50, max: 200 };

/** 250 blocks: paragraphs with a heading every 25th place. */
function longDoc(): { blocks: Block[]; ids: string[] } {
  const body = paragraphs('lp', BLOCKS - 10);
  const blocks: Block[] = [];
  for (let i = 0; i < 10; i++) {
    blocks.push(heading(`lh${i}`, 2, `Part ${i + 1}`));
    blocks.push(...body.slice(i * 24, i * 24 + 24));
  }
  return { blocks, ids: blocks.map((b) => b.id) };
}

/** Installs the latency probe: for the first `kinds` event in each frame, the time to the end of that frame. */
async function installProbe(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as unknown as { __foLatency: Record<string, number[]> };
    w.__foLatency = {};
    const pending: Record<string, number | null> = {};
    const after = (fn: () => void) => {
      const channel = new MessageChannel();
      channel.port1.onmessage = fn;
      channel.port2.postMessage(0);
    };
    for (const kind of ['keydown', 'pointermove']) {
      w.__foLatency[kind] = [];
      pending[kind] = null;
      window.addEventListener(
        kind,
        (event) => {
          if (pending[kind] !== null) return;
          const now = performance.now();
          const start = event.timeStamp > 0 && event.timeStamp <= now ? event.timeStamp : now;
          pending[kind] = start;
          requestAnimationFrame(() =>
            after(() => {
              w.__foLatency[kind]?.push(performance.now() - start);
              pending[kind] = null;
            }),
          );
        },
        { capture: true, passive: true },
      );
    }
  });
}

async function takeSamples(page: Page, kind: string): Promise<number[]> {
  return page.evaluate((k) => {
    const w = window as unknown as { __foLatency: Record<string, number[]> };
    const out = w.__foLatency[k] ?? [];
    w.__foLatency[k] = [];
    return out;
  }, kind);
}

function stats(samples: number[]): { n: number; p50: number; p95: number; max: number } {
  const sorted = [...samples].sort((a, b) => a - b);
  const at = (q: number) => Math.round(sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] ?? 0);
  return { n: sorted.length, p50: at(0.5), p95: at(0.95), max: Math.round(sorted[sorted.length - 1] ?? 0) };
}

function report(name: string, value: unknown): void {
  test.info().annotations.push({ type: `perf: ${name}`, description: JSON.stringify(value) });
}

test.describe('a 250-block page', () => {
  test.setTimeout(90_000);

  test('opens within the budget, takes typing within budget and drags within budget', async ({ page, seed }) => {
    const { blocks, ids } = longDoc();
    const post = await seed({ title: 'A long page', doc: doc(...blocks) });
    await installProbe(page);

    await test.step('load', async () => {
      await page.goto(`/admin/edit/${post.id}`);
      const handle = await page.waitForFunction(
        (count) => {
          const ready = document.querySelector('#fo-editor-title') !== null && document.querySelectorAll('[data-fo-canvas] [data-block-id]').length === count;
          return ready ? performance.now() : null;
        },
        BLOCKS,
        { polling: 'raf', timeout: 15_000 },
      );
      const loadMs = Math.round(Number(await handle.jsonValue()));
      report('load ms', loadMs);
      expect(loadMs, `the 250-block page took ${loadMs} ms to open`).toBeLessThan(LOAD_BUDGET_MS);
    });

    await test.step('typing at the end of the page', async () => {
      const last = ids[ids.length - 1] as string;
      await editText(page, last, 'end');
      await takeSamples(page, 'keydown');
      const words = ' The last paragraph grows by one sentence, typed a key at a time.';
      await typeText(page, words);
      await expect(canvasBlock(page, last)).toContainText(words.trim());
      const typing = stats(await takeSamples(page, 'keydown'));
      report('typing ms', typing);
      expect(typing.n).toBeGreaterThanOrEqual(words.length - 2);
      expect(typing.p95, `typing p95 ${typing.p95} ms`).toBeLessThanOrEqual(TYPING_BUDGET.p95);
      expect(typing.max, `typing max ${typing.max} ms`).toBeLessThanOrEqual(TYPING_BUDGET.max);
    });

    await test.step('dragging near the top of the page', async () => {
      const scroller = page.locator('[data-fo-canvas-scroller]');
      await scroller.evaluate((el) => el.scrollTo(0, 0));
      const moved = ids[2] as string;
      const target = ids[5] as string;
      // The canvas scrolls by itself while the pointer is in the top or bottom fifth of the scroller (dnd-kit's
      // auto-scroll threshold, 12.7), and the slot under a resting pointer then moves with the page. The drop point
      // must sit between those bands; this says so plainly if a layout change ever puts it inside one.
      await revealHandle(page, moved);
      const drop = await pointIn(canvasBlock(page, target), 'bottom');
      const band = await scroller.evaluate((el) => {
        const r = el.getBoundingClientRect();
        return { top: r.top + r.height * 0.2, bottom: r.bottom - r.height * 0.2 };
      });
      expect(drop.y, 'the drop point is in the auto-scroll band at the top of the canvas').toBeGreaterThan(band.top);
      expect(drop.y, 'the drop point is in the auto-scroll band at the bottom of the canvas').toBeLessThan(band.bottom);
      await takeSamples(page, 'pointermove');
      await dragBlock(page, moved, drop, { parent: 'root', index: 6 }, { steps: 40 });
      const expected = ids.filter((id) => id !== moved);
      expected.splice(5, 0, moved);
      await expectOrder(page, expected);
      const drag = stats(await takeSamples(page, 'pointermove'));
      report('drag ms', drag);
      expect(drag.n).toBeGreaterThanOrEqual(20);
      expect(drag.p95, `drag p95 ${drag.p95} ms`).toBeLessThanOrEqual(DRAG_BUDGET.p95);
      expect(drag.max, `drag max ${drag.max} ms`).toBeLessThanOrEqual(DRAG_BUDGET.max);
    });

    expect((await canvasOrder(page)).length).toBe(BLOCKS);
  });
});
