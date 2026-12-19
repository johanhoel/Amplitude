// Reduced motion in the admin (PLAN 13.11, 13.17): nothing keeps moving. The spinner stands still, and an animation
// that repeats forever runs once and stops instead of cycling thousands of times a frame at a 0.01 ms duration.
import { expect, test } from '../helpers/editor.js';
import { en } from '../helpers/i18n.js';

test.use({ contextOptions: { reducedMotion: 'reduce' } });

test('the spinner and endless animations stand still with reduced motion', async ({ page }) => {
  // Hold the library's answer back, so the screen shows its spinner.
  let release: () => void = () => undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/api/v1/media?*', async (route) => {
    await held;
    await route.continue();
  });
  await page.goto('/admin/media');
  const spinner = page.getByRole('img', { name: en('shell.loading') }).first();
  await expect(spinner).toBeVisible();
  expect(await spinner.evaluate((el) => el.querySelector('svg')?.getAnimations().length)).toBe(0);

  // Any other animation that repeats forever: after a frame it has run its one short pass and is gone.
  const running = await page.evaluate(async () => {
    const style = document.createElement('style');
    style.textContent = '@keyframes fo-probe { to { opacity: 0.5; } } .fo-probe { animation: fo-probe 1s linear infinite; }';
    document.head.append(style);
    const probe = document.createElement('div');
    probe.className = 'fo-probe';
    document.body.append(probe);
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const count = probe.getAnimations().length;
    probe.remove();
    style.remove();
    return count;
  });
  expect(running).toBe(0);
  release();
});
