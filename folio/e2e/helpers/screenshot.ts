// Screenshots for docs/screenshots (PLAN 17.1): a fixed clock, every image loaded, fonts ready and the caret
// hidden, then the PNG from Playwright becomes a JPEG at quality 82 and the viewport width (1280, or 390 on a phone).
import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import sharp from 'sharp';

const SHOTS_DIR = fileURLToPath(new URL('../../docs/screenshots/', import.meta.url));

/** The time every screenshot page sees (17.1). */
export const FIXED_TIME = '2026-12-01T10:00:00Z';

/** The phone viewport of 17.1; phone shots have names ending in `-mobile`. */
export const PHONE = { width: 390, height: 844 };

/** Call before the first page.goto of a screenshot test. */
export async function prepareShot(page: Page): Promise<void> {
  await page.clock.setFixedTime(FIXED_TIME);
}

/** Loads lazy images now, so a full-page shot has no empty frames below the fold, and waits for them and the fonts. */
async function settle(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const images = [...document.images];
    for (const img of images) img.loading = 'eager';
    // decode() resolves once the image has loaded and can be drawn; a broken image is left as it is.
    await Promise.all(images.map((img) => img.decode().catch(() => undefined)));
    await document.fonts.ready;
  });
}

/** Writes docs/screenshots/<name>.jpg from the viewport, or from the whole page with `fullPage`. */
export async function saveShot(page: Page, name: string, opts: { fullPage?: boolean } = {}): Promise<void> {
  await settle(page);
  const png = await page.screenshot({ fullPage: opts.fullPage ?? false, animations: 'disabled', caret: 'hide' });
  const width = page.viewportSize()?.width ?? 1280;
  await mkdir(SHOTS_DIR, { recursive: true });
  await sharp(png).resize({ width }).jpeg({ quality: 82, mozjpeg: true }).toFile(`${SHOTS_DIR}${name}.jpg`);
}
