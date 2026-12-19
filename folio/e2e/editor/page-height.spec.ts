// The editor fills the window and no more (12, 13.1). The canvas, the library and the inspector scroll on their own,
// and the page itself never scrolls. The inspector's visually hidden inputs used to sit outside its scrolling, so a
// selected block made the page taller than the window. A scroll wheel then moved the whole editor, top bar and all,
// and a drag near the bottom of the window scrolled the page under the pointer.
import type { Page } from '@playwright/test';
import { bid, doc, paragraph, section } from '../helpers/content.js';
import { expect, seedAndOpen, selectBlock, test } from '../helpers/editor.js';
import { en } from '../helpers/i18n.js';

/** How far the page itself can scroll. */
function pageOverflow(page: Page): Promise<number> {
  return page.evaluate(() => document.documentElement.scrollHeight - document.documentElement.clientHeight);
}

/** Selects block `id` and waits until the inspector shows its settings. */
async function selectAndInspect(page: Page, id: string, titleKey: string): Promise<void> {
  await selectBlock(page, id);
  await expect(page.locator('#fo-inspector').getByRole('heading', { name: en(titleKey), exact: true })).toBeVisible();
}

for (const height of [720, 600]) {
  test(`in a window ${height} px tall, the page never grows taller than the window`, async ({ page, seed }) => {
    await page.setViewportSize({ width: 1280, height });
    await seedAndOpen(
      page,
      seed,
      'Visiting hours',
      doc(
        paragraph('visitintro', 'The garden opens in spring.'),
        section('visitsec', [paragraph('visitdays', 'We open on weekdays.'), paragraph('visitsat', 'On Saturdays we open at nine.')]),
      ),
    );
    expect(await pageOverflow(page), 'page overflow with nothing selected').toBe(0);

    await selectAndInspect(page, bid('visitintro'), 'blocks.paragraph.title');
    expect(await pageOverflow(page), 'page overflow with a paragraph selected').toBe(0);

    await selectAndInspect(page, bid('visitsec'), 'blocks.section.title');
    expect(await pageOverflow(page), 'page overflow with a section selected').toBe(0);
  });
}
