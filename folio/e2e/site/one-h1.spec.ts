// The one-h1 rule (PLAN 13.11, templates.md): every view of the demo site has exactly one h1, the main heading of
// that view, inside `main`. The theme's site title is not an h1 on any view.
import { expect, test } from '../helpers/server.js';
import { demoViews } from '../helpers/site.js';

test('every demo view has exactly one h1, inside main', async ({ page }) => {
  test.setTimeout(60_000);
  await page.clock.setFixedTime(new Date('2026-12-18T09:00:00Z'));
  for (const view of await demoViews(page)) {
    await test.step(`${view.name} (${view.path})`, async () => {
      await page.goto(view.path);
      const h1 = page.locator('h1');
      await expect.soft(h1, `h1 count on ${view.path}`).toHaveCount(1);
      await expect.soft(page.locator('main h1'), `the h1 of ${view.path} is in main`).toHaveCount(1);
      expect.soft((await h1.first().innerText()).trim().length, `the h1 of ${view.path} has text`).toBeGreaterThan(0);
    });
  }
});
