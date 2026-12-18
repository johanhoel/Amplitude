// The axe check of the UI kit demo page (PLAN 13.11, 16.3): builds the page with Vite, serves it, and runs axe-core
// with the WCAG 2.0, 2.1 and 2.2 A and AA tags in the light and dark token sets, at desktop and phone widths, with
// the menus, popover, dialogs, toasts and error summary open. Serious and critical violations fail the run.
//
// Usage: node packages/admin/test/ui/kit/axe.mjs [--out <folder>] [--shots <folder>]
// The build goes to --out (default: a temporary folder). --shots writes a screenshot of each state there.
import { createReadStream } from 'node:fs';
import { mkdtemp, stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import AxeBuilder from '@axe-core/playwright';
import react from '@vitejs/plugin-react';
import { chromium } from 'playwright';
import { build } from 'vite';

const here = fileURLToPath(new URL('.', import.meta.url));
const root = resolve(here, '../../../../..');
const args = process.argv.slice(2);
const argOf = (name) => {
  const i = args.indexOf(name);
  return i === -1 ? undefined : args[i + 1];
};
const out = argOf('--out') ?? (await mkdtemp(join(tmpdir(), 'folio-kit-')));
const shots = argOf('--shots');

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const FAILING = new Set(['serious', 'critical']);
const sharedModules = 'schema|richtext|render|registry|blocks|fields|caps|i18n|lang|templates|hooks|icons|util';

await build({
  root: here,
  base: './',
  configFile: false,
  logLevel: 'error',
  plugins: [react()],
  resolve: {
    alias: [{ find: new RegExp(`^@folio/shared/(${sharedModules})$`), replacement: `${root}/packages/shared/src/$1/index.ts` }],
  },
  build: { outDir: out, emptyOutDir: true },
});

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };
const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname)).replace(/^[/\\]+/, '');
  const file = join(out, path === '' ? 'index.html' : path);
  if (!file.startsWith(out)) {
    res.writeHead(403).end();
    return;
  }
  try {
    if (!(await stat(file)).isFile()) throw new Error('not a file');
    res.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream' });
    createReadStream(file).pipe(res);
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((done) => server.listen(0, '127.0.0.1', done));
const base = `http://127.0.0.1:${server.address().port}/`;

const browser = await chromium.launch();
const failures = [];
const notes = [];

async function check(page, name) {
  const results = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  for (const v of results.violations) {
    const line = `${name}: ${v.id} (${v.impact}) ${v.help}\n${v.nodes
      .slice(0, 4)
      .map((n) => `    ${n.target.join(' ')} ${n.failureSummary?.split('\n').join(' ') ?? ''}`)
      .join('\n')}`;
    (FAILING.has(v.impact) ? failures : notes).push(line);
  }
  // The whole page for the plain states; the viewport for open overlays, which are fixed to it.
  if (shots) await page.screenshot({ path: join(shots, `kit-${name}.png`), fullPage: /(desktop|phone)$/.test(name) });
  console.log(`${name}: ${results.violations.length} violations, ${results.passes.length} rules passed`);
}

/** Controls that take a pointer and are smaller than 24x24 CSS px without enough spacing (WCAG 2.5.8). */
async function smallTargets(page, name) {
  const small = await page.evaluate(() => {
    const found = [];
    const selector = 'button, a[href], input:not([type=hidden]), select, [role=tab], [role=menuitem], [role=menuitemcheckbox], [role=option]';
    for (const el of document.querySelectorAll(selector)) {
      const box = el.getBoundingClientRect();
      if (box.width === 0 || box.height === 0) continue;
      const style = getComputedStyle(el);
      if (style.visibility === 'hidden' || Number(style.opacity) === 0) continue;
      // Inline links in running text are exempt (2.5.8 exception "inline").
      if (el.tagName === 'A' && style.display === 'inline') continue;
      // Radios and checkboxes inside a label take the label's size.
      const label = el.closest('label');
      const target = label && (el.type === 'radio' || el.type === 'checkbox') ? label.getBoundingClientRect() : box;
      if (target.width < 24 || target.height < 24) found.push(`${el.tagName.toLowerCase()} "${el.getAttribute('aria-label') ?? el.textContent?.trim().slice(0, 30) ?? ''}" ${Math.round(target.width)}x${Math.round(target.height)}`);
    }
    return found;
  });
  for (const s of small) notes.push(`${name}: small target ${s}`);
}

for (const scheme of ['light', 'dark']) {
  for (const [label, viewport] of [
    ['desktop', { width: 1280, height: 900 }],
    ['phone', { width: 390, height: 844 }],
  ]) {
    const context = await browser.newContext({ viewport, reducedMotion: 'reduce' });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text());
    });
    await page.goto(`${base}?scheme=${scheme}`);
    await page.getByRole('heading', { name: 'UI kit' }).waitFor();
    await page.getByRole('radio', { name: 'Primary' }).first().waitFor();
    const name = `${scheme}-${label}`;
    await check(page, name);
    await smallTargets(page, name);

    if (label === 'desktop') {
      await page.getByRole('button', { name: 'Row actions' }).click();
      await page.getByRole('menu', { name: 'Row actions' }).waitFor();
      await check(page, `${name}-menu`);
      await page.keyboard.press('Escape');

      await page.getByRole('button', { name: 'Filters' }).click();
      await page.getByRole('dialog', { name: 'Filters' }).waitFor();
      await check(page, `${name}-popover`);
      await page.keyboard.press('Escape');

      await page.getByRole('button', { name: 'Open dialog' }).click();
      await page.getByRole('dialog', { name: 'Edit link' }).waitFor();
      await page.getByRole('button', { name: 'More' }).click();
      await check(page, `${name}-modal-menu`);
      await page.keyboard.press('Escape');
      await page.keyboard.press('Escape');

      await page.getByRole('button', { name: 'Show a toast' }).click();
      await page.getByRole('combobox', { name: 'Find a fruit' }).fill('an');
      await page.getByRole('option', { name: 'Banana' }).waitFor();
      await check(page, `${name}-toast-combobox`);
      await page.keyboard.press('Escape');

      await page.getByRole('button', { name: 'Choose from the media library' }).click();
      await page.getByRole('dialog', { name: 'Choose media' }).waitFor();
      await page.getByRole('radio', { name: 'Garden' }).waitFor();
      await check(page, `${name}-media`);
      await page.keyboard.press('Escape');

      await page.getByRole('button', { name: 'Save settings' }).click();
      await page.getByRole('heading', { name: /problems? with this form/ }).waitFor();
      await check(page, `${name}-errors`);

      await page.getByRole('checkbox', { name: 'Select Summer menu' }).check();
      await page.getByRole('rowheader', { name: /Summer menu/ }).hover();
      await check(page, `${name}-list-selected`);
    }
    for (const e of errors) failures.push(`${name}: console error ${e}`);
    await context.close();
  }
}

await browser.close();
server.close();

if (notes.length > 0) console.log(`\nNot failing (moderate or minor, or for review):\n${notes.join('\n')}`);
if (failures.length > 0) {
  console.error(`\nFailing:\n${failures.join('\n')}`);
  process.exit(1);
}
console.log('\nNo serious or critical violations.');
