// Every view of the demo site in the base theme renders with no console errors, no uncaught exceptions, no CSP
// violations and no failed requests (PLAN 16.3 `site/`). Base is the one theme of phase 1; the other four join
// this list when they ship. Requests that would leave the test server are refused and listed, so a run never
// reaches the internet and an unexpected outside request fails the check.
import { expect, test } from '../helpers/server.js';
import { cspEvents, demoViews, isOutside, watchPage } from '../helpers/site.js';

test('the base theme renders every demo view cleanly', async ({ page, folio }) => {
  test.setTimeout(90_000);
  // Dates on the site come from the server; the browser clock is fixed so nothing client-side depends on today.
  await page.clock.setFixedTime(new Date('2026-12-18T09:00:00Z'));
  const outside: string[] = [];
  await page.route(
    (url) => isOutside(url.toString(), folio.url),
    async (route) => {
      outside.push(route.request().url());
      await route.abort('blockedbyclient');
    },
  );
  const watch = await watchPage(page, folio.url);
  const views = await demoViews(page);
  // Lazy images do not hold up the load event. Each view waits until the network is quiet, so its own images are
  // checked, and the next goto does not cancel them and count the cancelled requests against the next view.
  await page.waitForLoadState('networkidle');

  for (const view of views) {
    await test.step(`${view.name} (${view.path})`, async () => {
      watch.clear();
      outside.length = 0;
      const response = await page.goto(view.path, { waitUntil: 'networkidle' });
      expect.soft(response?.status(), `${view.path} status`).toBe(view.status);
      await expect.soft(page.locator('main')).toBeVisible();
      await expect.soft(page.locator('link[rel="stylesheet"]').first()).toBeAttached();
      expect.soft(response?.headers()['content-security-policy'], `${view.path} sends a CSP`).toContain("script-src 'self'");

      // Chromium logs the 404 view's own document status as a failed resource; that line is the expected answer.
      const consoleErrors = watch.console.filter((line) => !(view.status === 404 && line.includes('status of 404') && line.includes(view.path)));
      expect.soft(consoleErrors, `console errors on ${view.path}`).toEqual([]);
      expect.soft(watch.pageErrors, `uncaught exceptions on ${view.path}`).toEqual([]);
      expect.soft([...watch.csp, ...(await cspEvents(page))], `CSP violations on ${view.path}`).toEqual([]);
      expect.soft(watch.failedRequests, `failed requests on ${view.path}`).toEqual([]);
      expect.soft(outside, `requests leaving the site on ${view.path}`).toEqual([]);
    });
  }
});
