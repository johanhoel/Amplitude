// Block layout in the base theme, measured in Chromium (PLAN 4.10, templates.md 3.5). Every block in a flow keeps
// the gap blocks.css gives it, so a paragraph never touches the embed below it and a quote never touches the
// full-width section above it; content.css once reset the margins of p, headings, figures and quotes with a
// stronger selector than the flow rule, and those blocks touched. And a cover's image fills the cover on a phone,
// where its img rule once gave the image its own height instead. On the demo site: one left edge on a phone for
// the header, a page title, the text, the cards and the footer; no empty footer columns, in the stack on a phone or
// in the row on a desktop; the footer at the bottom of the window on a short page; and the white text on the Home
// cover at 4.5:1 or more.
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { chromium, type Browser, type Page } from 'playwright';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { newBlockId, type Block } from '@folio/shared/schema';
import * as demoModule from '../../demo/demo.js';
import { seedDemoAtStart } from '../../src/runtime/demo.js';
import type { TestSite } from '../support.js';
import { makeDemoSite } from '../demo/helpers.js';
import { block, doc, heading, paragraph, pathOf, siteFixture, type SiteFixture } from './helpers.js';

const MAP_URL = 'https://www.openstreetmap.org/?mlat=59.3293&mlon=18.0686#map=16/59.3293/18.0686';

function container(type: string, attrs: Record<string, unknown>, inner: Block[]): Block {
  return { id: newBlockId(), type, attrs, inner };
}

/** The vertical gap in px between each pair of neighbors in the page's content flows, as `a -> b: gap`. */
const GAPS = `(() => {
  const name = (el) => el.tagName.toLowerCase() + '.' + (el.className.split(' ')[0] || '');
  const out = [];
  for (const flow of document.querySelectorAll('main .fo-content, main .fo-section-inner, main .fo-cover-inner, main .fo-column')) {
    const kids = [...flow.children];
    for (let i = 1; i < kids.length; i++) {
      const gap = Math.round(kids[i].getBoundingClientRect().top - kids[i - 1].getBoundingClientRect().bottom);
      out.push(name(kids[i - 1]) + ' -> ' + name(kids[i]) + ': ' + gap);
    }
  }
  return out;
})()`;

describe('block spacing in the base theme', { timeout: 30_000 }, () => {
  let f: SiteFixture;
  let server: Server;
  let browser: Browser;
  let base: string;
  let path: string;

  beforeAll(async () => {
    f = await siteFixture();
    const saved = await f.save({
      type: 'page',
      title: 'Spacing',
      layout: 'full-width',
      doc: doc(
        heading('Spacing', 1),
        paragraph('We are on the east bank, next to the footbridge.'),
        block('core/embed', { url: MAP_URL, aspect: '4/3', title: 'Map' }),
        paragraph('A paragraph after the map.'),
        paragraph('A second paragraph.'),
        container('core/section', {}, [heading('In a section'), paragraph('Text in the section.')]),
        container('core/section', {}, [paragraph('A second band right after the first.')]),
        block('core/quote', { body: [{ type: 'paragraph', content: [{ type: 'text', text: 'A pull quote.' }] }], variant: 'pull' }),
        heading('After the quote'),
        paragraph('The end.'),
      ),
    });
    path = pathOf(saved);
    server = await new Promise<Server>((resolve) => {
      const s = f.app.listen(0, '127.0.0.1', () => resolve(s));
    });
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    browser = await chromium.launch();
  }, 60_000);

  afterAll(async () => {
    await browser?.close();
    await new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve()));
    f?.close();
  });

  it('keeps a gap between neighboring blocks, except between two full-width bands', async () => {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    const res = await page.goto(`${base}${path}`, { waitUntil: 'load' });
    expect(res?.status()).toBe(200);
    const gaps = (await page.evaluate(GAPS)) as string[];
    await page.close();
    expect(gaps).toEqual([
      'h1.fo-heading -> p.fo-paragraph: 16',
      'p.fo-paragraph -> figure.fo-embed: 24',
      'figure.fo-embed -> p.fo-paragraph: 24',
      'p.fo-paragraph -> p.fo-paragraph: 24',
      'p.fo-paragraph -> section.fo-section: 40',
      'section.fo-section -> section.fo-section: 0',
      'section.fo-section -> blockquote.fo-quote: 40',
      'blockquote.fo-quote -> h2.fo-heading: 24',
      'h2.fo-heading -> p.fo-paragraph: 16',
      'h2.fo-heading -> p.fo-paragraph: 16',
    ]);
  });
});

/** The box of the first cover and of its image, as [top, left, width, height] in whole px. */
const COVER_BOXES = `(() => {
  const box = (el) => {
    const r = el.getBoundingClientRect();
    return [Math.round(r.top), Math.round(r.left), Math.round(r.width), Math.round(r.height)];
  };
  const cover = document.querySelector('.fo-cover');
  return [box(cover), box(cover.querySelector('.fo-cover-img'))];
})()`;

describe('the demo home in the base theme', { timeout: 30_000 }, () => {
  let site: TestSite;
  let server: Server;
  let browser: Browser;
  let base: string;

  beforeAll(async () => {
    site = await makeDemoSite();
    const load = async () => ({ seedDemo: demoModule.seedDemo, addDemoContent: demoModule.addDemoContent });
    await seedDemoAtStart({ db: site.db, config: site.config, log: site.log }, load);
    server = await new Promise<Server>((resolve) => {
      const s = site.app.listen(0, '127.0.0.1', () => resolve(s));
    });
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    browser = await chromium.launch();
  }, 60_000);

  afterAll(async () => {
    await browser?.close();
    await new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve()));
    site?.close();
  });

  it('fills the cover with its image on a phone and on a desktop', async () => {
    for (const viewport of [
      { width: 390, height: 844 },
      { width: 1280, height: 800 },
    ]) {
      const page = await browser.newPage({ viewport });
      const res = await page.goto(`${base}/`, { waitUntil: 'load' });
      expect(res?.status()).toBe(200);
      const [cover, image] = (await page.evaluate(COVER_BOXES)) as [number[], number[]];
      await page.close();
      expect(cover[3], `${viewport.width} px`).toBeGreaterThan(400);
      expect(image, `${viewport.width} px`).toEqual(cover);
    }
  });
});

/** The left edge in whole px of the first element each selector finds, or null when it finds none. */
const LEFT_EDGES = `((selectors) => Object.fromEntries(selectors.map((s) => {
  const el = document.querySelector(s);
  return [s, el ? Math.round(el.getBoundingClientRect().left) : null];
})))`;

/** WCAG 2.x relative luminance of an sRGB color given as 0 to 255 channels. */
function luminance(r: number, g: number, b: number): number {
  const lin = (c: number) => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function contrast(a: number, b: number): number {
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

/**
 * The lowest contrast between the text of each element `selector` finds in the cover and the cover behind it: the
 * text and borders are made transparent, the boxes of the text lines are captured, and the pixel there closest to
 * the text color sets the ratio. The text has to be inside the window.
 */
async function coverTextContrast(page: Page, selector: string): Promise<Array<{ text: string; ratio: number }>> {
  const items = (await page.evaluate(`(() => [...document.querySelectorAll(${JSON.stringify(selector)})].map((el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    const rects = [...range.getClientRects()].filter((r) => r.width > 0 && r.height > 0)
      .map((r) => ({ x: r.left, y: r.top, width: r.width, height: r.height }));
    return { text: el.textContent.trim(), color: getComputedStyle(el).color, rects };
  }))()`)) as Array<{ text: string; color: string; rects: Array<{ x: number; y: number; width: number; height: number }> }>;
  await page.addStyleTag({ content: '.fo-cover-inner * { color: transparent !important; border-color: transparent !important; text-decoration-color: transparent !important; }' });
  const out: Array<{ text: string; ratio: number }> = [];
  for (const item of items) {
    const [r, g, b] = (item.color.match(/\d+(?:\.\d+)?/g) ?? []).map(Number) as [number, number, number];
    const text = luminance(r, g, b);
    let worst = Infinity;
    for (const rect of item.rects) {
      // In the window, never fullPage: a full-page capture makes the window as tall as the page, and the cover's
      // 75vh height and the text in it move away from the boxes measured.
      const png = await page.screenshot({ clip: rect });
      const { data, info } = await sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true });
      for (let i = 0; i < info.width * info.height * 3; i += 3) {
        worst = Math.min(worst, contrast(text, luminance(data[i] ?? 0, data[i + 1] ?? 0, data[i + 2] ?? 0)));
      }
    }
    out.push({ text: item.text, ratio: Math.round(worst * 100) / 100 });
  }
  return out;
}

describe('the demo site in the base theme', { timeout: 60_000 }, () => {
  let site: TestSite;
  let server: Server;
  let browser: Browser;
  let base: string;

  beforeAll(async () => {
    site = await makeDemoSite();
    const load = async () => ({ seedDemo: demoModule.seedDemo, addDemoContent: demoModule.addDemoContent });
    await seedDemoAtStart({ db: site.db, config: site.config, log: site.log }, load);
    server = await new Promise<Server>((resolve) => {
      const s = site.app.listen(0, '127.0.0.1', () => resolve(s));
    });
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    browser = await chromium.launch();
  }, 60_000);

  afterAll(async () => {
    await browser?.close();
    await new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve()));
    site?.close();
  });

  async function edges(path: string, width: number, selectors: string[]): Promise<Record<string, number | null>> {
    const page = await browser.newPage({ viewport: { width, height: 844 } });
    const res = await page.goto(`${base}${path}`, { waitUntil: 'load' });
    expect(res?.status(), path).toBe(200);
    const out = (await page.evaluate(`${LEFT_EDGES}(${JSON.stringify(selectors)})`)) as Record<string, number | null>;
    await page.close();
    return out;
  }

  it('starts the header, a page title, the text, the cards and the footer at one edge on a phone', async () => {
    const chrome = ['header .fo-site-title', 'footer .fo-site-title', 'footer .fo-divider', 'footer .fo-section-inner > p'];
    const about = await edges('/about/', 390, [...chrome, 'main h1', 'main .entry-content > p', 'main .fo-table']);
    const journal = await edges('/journal/', 390, [...chrome, 'main h1', 'main .card']);
    const home = await edges('/', 390, [...chrome, 'main .fo-section-inner > h2', 'main .fo-post-list', 'main .fo-quote']);
    for (const [path, found] of Object.entries({ '/about/': about, '/journal/': journal, '/': home })) {
      for (const [selector, left] of Object.entries(found)) expect(left, `${path} ${selector}`).toBe(24);
    }
    // On a desktop the page title stays over the text of the content column.
    const wide = await edges('/about/', 1280, ['main h1', 'main .entry-content > p']);
    expect(wide['main h1']).toBe(wide['main .entry-content > p']);
  });

  it('keeps the flow gap above the social links on Visit us', async () => {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    await page.goto(`${base}/visit/`, { waitUntil: 'load' });
    const gap = (await page.evaluate(`(() => {
      const list = document.querySelector('main .fo-social-links');
      return Math.round(list.getBoundingClientRect().top - list.previousElementSibling.getBoundingClientRect().bottom);
    })()`)) as number;
    await page.close();
    expect(gap).toBe(24);
  });

  it('leaves no gap for the empty footer columns on a phone', async () => {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await page.goto(`${base}/about/`, { waitUntil: 'load' });
    const gap = (await page.evaluate(`(() => {
      const tagline = document.querySelector('footer .fo-site-tagline').getBoundingClientRect();
      const divider = document.querySelector('footer .fo-divider').getBoundingClientRect();
      return Math.round(divider.top - tagline.bottom);
    })()`)) as number;
    await page.close();
    // The flow gap between the columns block and the divider, and nothing for the two columns with no menu.
    expect(gap).toBe(24);
  });

  it('leaves out the empty footer columns on a desktop, so the one left takes the full width', async () => {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    await page.goto(`${base}/about/`, { waitUntil: 'load' });
    const found = (await page.evaluate(`(() => {
      const footer = document.querySelector('footer.fo-part-footer');
      const width = footer.querySelector('.fo-divider').getBoundingClientRect().width;
      const columns = [...footer.querySelectorAll('.fo-column')].map((c) => ({
        blocks: c.children.length,
        width: Math.round(c.getBoundingClientRect().width),
      }));
      const tracks = [...footer.querySelectorAll('.fo-columns')].map((g) => [getComputedStyle(g).gridTemplateColumns.split(' ').length, g.children.length]);
      return { width: Math.round(width), columns, tracks };
    })()`)) as { width: number; columns: Array<{ blocks: number; width: number }>; tracks: Array<[number, number]> };
    await page.close();
    // The demo site has no footer or social menu yet and one language, so of the three columns of footer.json only
    // the site title and tagline are left, as wide as the divider under them, with no grid track held for the
    // other two.
    expect(found.columns).toEqual([{ blocks: 2, width: found.width }]);
    expect(found.tracks.filter(([tracks, children]) => tracks !== children)).toEqual([]);
  });

  it('keeps the footer at the bottom of the window on a short page', async () => {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    const res = await page.goto(`${base}/no-such-page/`, { waitUntil: 'load' });
    expect(res?.status()).toBe(404);
    const [bottom, height] = (await page.evaluate(
      `[Math.round(document.querySelector('footer.fo-part-footer').getBoundingClientRect().bottom), document.documentElement.scrollHeight]`,
    )) as [number, number];
    await page.close();
    expect(bottom).toBe(900);
    expect(height).toBe(900);
  });

  it('shows the cover buttons in their own colors at load, and fades only into hover and focus', async () => {
    const read = `[...document.querySelectorAll('.fo-cover .fo-button')].map((el) => {
      const s = getComputedStyle(el);
      return [el.textContent, s.color, s.transitionDuration].join(' | ');
    })`;
    for (let i = 0; i < 3; i++) {
      const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
      await page.goto(`${base}/`, { waitUntil: 'load' });
      // Read at once: with the fade on the button itself, the outline label was still on its way from the
      // browser's link blue to white here in most loads.
      expect(await page.evaluate(read)).toEqual(['See the autumn menu | rgb(255, 255, 255) | 0s', 'Find us | rgb(255, 255, 255) | 0s']);
      await page.hover('.fo-cover .fo-button-outline');
      expect(await page.evaluate(`getComputedStyle(document.querySelector('.fo-cover .fo-button-outline')).transitionDuration`)).toBe('0.15s, 0.15s, 0.15s');
      await page.close();
    }
    const reduced = await browser.newPage({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
    await reduced.goto(`${base}/`, { waitUntil: 'load' });
    await reduced.hover('.fo-cover .fo-button-outline');
    expect(await reduced.evaluate(`getComputedStyle(document.querySelector('.fo-cover .fo-button-outline')).transitionDuration`)).toBe('0s');
    await reduced.close();
  });

  it('gives the white text on the Home cover at least 4.5:1 against the picture behind it (WCAG 1.4.3)', async () => {
    for (const viewport of [
      { width: 1280, height: 800 },
      { width: 390, height: 844 },
    ]) {
      // bypassCSP: the site's CSP refuses the style tag that hides the text for the capture. Reduced motion turns
      // the button fades off (content.css), so the label does not fade out during the capture.
      const page = await browser.newPage({ viewport, bypassCSP: true, reducedMotion: 'reduce' });
      await page.goto(`${base}/`, { waitUntil: 'load' });
      const found = await coverTextContrast(page, '.fo-cover-inner > h1, .fo-cover-inner > p, .fo-cover-inner .fo-button-outline');
      await page.close();
      expect(found.map((f) => f.text)).toEqual(['Bread, coffee and a seat by the water', 'We bake every morning from six and pour coffee until the light goes.', 'Find us']);
      for (const { text, ratio } of found) expect(ratio, `${viewport.width} px: ${text}`).toBeGreaterThanOrEqual(4.5);
    }
  });
});
