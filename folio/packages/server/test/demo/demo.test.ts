// The demo seed (PLAN 15.4, 16.3, 17.1): FOLIO_DEMO=1 installs "Birch & Brook" with one account per role, generated
// media and pages and posts that use most core blocks, all through the content, media and account services.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import request from 'supertest';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ROLES } from '@folio/shared/caps';
import type { Post } from '@folio/shared/hooks';
import { walk, type FolioDoc } from '@folio/shared/schema';
import * as demoModule from '../../demo/demo.js';
import { DEMO_ACCOUNTS, DEMO_SITE } from '../../demo/demo.js';
import { ensureSetupCode } from '../../src/auth/setup-code.js';
import { getOption } from '../../src/db/options.js';
import { imageSources, mediaInfo } from '../../src/media/serve.js';
import { loadDemoModule, seedDemoAtStart, type DemoSeedResult } from '../../src/runtime/demo.js';
import { signIn, type TestSite } from '../support.js';
import { renderSite } from '../embeds/render-ctx.js';
import { TEST_DEMO_PASSWORD, crawlSite, headingLevels, makeDemoSite, skippedHeading } from './helpers.js';

const load = async () => ({ seedDemo: demoModule.seedDemo, addDemoContent: demoModule.addDemoContent });
const DEMO_DIR = new URL('../../demo/', import.meta.url);

function typesOf(doc: FolioDoc): Set<string> {
  const types = new Set<string>();
  walk(doc.blocks, (block) => {
    types.add(block.type);
  });
  return types;
}

/** Every link value in a document: link marks, button and image `href`, social link `url` (empty ones left out). */
function linksOf(doc: FolioDoc): string[] {
  return [...JSON.stringify(doc).matchAll(/"(?:href|url)":"([^"]*)"/g)].map((m) => m[1] ?? '').filter((href) => href !== '');
}

describe('the demo seed', () => {
  let site: TestSite;
  let result: DemoSeedResult;
  const now = Date.UTC(2026, 11, 1, 10, 0, 0);

  beforeAll(async () => {
    site = await makeDemoSite();
    const seeded = await seedDemoAtStart({ db: site.db, config: site.config, log: site.log, now }, load);
    if (!seeded) throw new Error('the seed did not run');
    result = seeded;
  }, 60_000);
  afterAll(() => site.close());

  it('installs the site in place of the wizard, kept out of search engines', () => {
    expect(getOption(site.db, 'site_title')).toBe('Birch & Brook');
    expect(getOption(site.db, 'site_tagline')).toBe(DEMO_SITE.tagline);
    expect(getOption(site.db, 'default_language')).toBe('en');
    expect(getOption(site.db, 'timezone')).toBe('Europe/Stockholm');
    expect(getOption(site.db, 'search_engines_visible')).toBe(false);
    expect(getOption(site.db, 'site_url')).toBe('http://127.0.0.1:8123');
    // Recorded, so `folio demo` and the wizard's "Load demo posts" add nothing more.
    expect(getOption(site.db, 'demo_content_at')).toBe(now);
    // No setup code: the site has users, so the wizard is gone (13.2 step 7).
    expect(ensureSetupCode(site.db, site.paths.setupCodeFile, { log: site.log, installUrl: 'http://127.0.0.1:8123/install' })).toBeNull();
    expect(existsSync(site.paths.setupCodeFile)).toBe(false);
  });

  it('makes one account per role, the administrator named demo, all with FOLIO_DEMO_PASSWORD', async () => {
    expect(result.admin.login).toBe('demo');
    expect(result.admin.role).toBe('administrator');
    expect(Object.keys(result.accounts).sort()).toEqual([...ROLES].sort());
    const rows = site.db.prepare('SELECT login, role, email, display_name, invited_at FROM users ORDER BY id').all() as Array<{
      login: string;
      role: string;
      email: string;
      display_name: string;
      invited_at: number | null;
    }>;
    expect(rows).toHaveLength(5);
    for (const row of rows) {
      const account = DEMO_ACCOUNTS[row.role as keyof typeof DEMO_ACCOUNTS];
      expect(row.login).toBe(account.login);
      expect(row.email).toMatch(/@home\.example\.net$/);
      // First names only (14.9).
      expect(row.display_name).toMatch(/^[A-Z][a-z]+$/);
      expect(row.invited_at).toBeNull();
    }
    for (const login of Object.values(result.accounts)) {
      const { agent } = await signIn(site, login, TEST_DEMO_PASSWORD);
      const me = await agent.get('/api/v1/users/me');
      expect(me.status, login).toBe(200);
    }
    // No mail went out for the accounts.
    expect(site.db.prepare('SELECT COUNT(*) AS n FROM jobs').get()).toEqual({ n: 0 });
  });

  it('saves four published pages and a static front page with the journal as the posts page', () => {
    expect(result.pages.map((p) => [p.title, p.status, p.type])).toEqual([
      ['Home', 'published', 'page'],
      ['About us', 'published', 'page'],
      ['Visit us', 'published', 'page'],
      ['Journal', 'published', 'page'],
    ]);
    const [home, , , journal] = result.pages as [Post, Post, Post, Post];
    expect(getOption(site.db, 'front_page')).toBe('page');
    expect(getOption(site.db, 'front_page_group')).toBe(home.translationGroup);
    expect(getOption(site.db, 'posts_page_group')).toBe(journal.translationGroup);
  });

  it('saves posts by several authors, with dates in the past, one sticky and one waiting for review', () => {
    const byTitle = new Map(result.posts.map((p) => [p.title, p]));
    expect(result.posts).toHaveLength(5);
    expect(result.posts.filter((p) => p.status === 'published')).toHaveLength(4);
    expect(byTitle.get('Notes for the winter menu')?.status).toBe('pending');
    expect(byTitle.get('Sourdough on Saturdays')?.sticky).toBe(true);
    expect(byTitle.get('The autumn menu')?.featuredMediaId).toBe(result.media[1]?.id);
    const authors = new Set(result.posts.map((p) => p.authorName));
    expect(authors).toEqual(new Set(['Astrid', 'Elin', 'Jonas', 'Nils']));
    for (const post of result.posts.filter((p) => p.status === 'published')) {
      expect(post.publishedAt).not.toBeNull();
      expect(post.publishedAt ?? now).toBeLessThan(now);
    }
    expect(byTitle.get('Sourdough on Saturdays')?.publishedAt).toBe(now - 2 * 86_400_000);
  });

  it('uses most core blocks', () => {
    const used = new Set<string>();
    for (const post of [...result.pages, ...result.posts]) for (const type of typesOf(post.doc)) used.add(type);
    for (const type of [
      'core/paragraph',
      'core/heading',
      'core/list',
      'core/quote',
      'core/code',
      'core/table',
      'core/html',
      'core/section',
      'core/group',
      'core/columns',
      'core/column',
      'core/cover',
      'core/buttons',
      'core/button',
      'core/spacer',
      'core/divider',
      'core/image',
      'core/gallery',
      'core/audio',
      'core/file',
      'core/embed',
      'core/post-list',
      'core/search',
      'core/social-links',
    ]) {
      expect(used, type).toContain(type);
    }
    expect(used.size).toBeGreaterThanOrEqual(24);
  });

  it('links pages and posts with internal links that point at saved posts', () => {
    const groups = new Set([...result.pages, ...result.posts].map((p) => p.translationGroup));
    const home = result.pages[0] as Post;
    const internal = linksOf(home.doc).filter((href) => href.startsWith('folio:post/'));
    expect(internal.length).toBeGreaterThanOrEqual(3);
    for (const href of internal) expect(groups).toContain(href.slice('folio:post/'.length));
    for (const post of [...result.pages, ...result.posts]) {
      for (const href of linksOf(post.doc)) {
        expect(href, href).toMatch(/^(folio:post\/[0-9a-f-]{36}|mailto:hello@home\.example\.net|https:\/\/www\.(youtube|openstreetmap)\.\S+)$/);
      }
    }
  });

  it('imports generated art, a menu PDF and a bell sound through the upload pipeline', async () => {
    expect(result.media.map((m) => [m.mime, m.kind])).toEqual([
      ['image/jpeg', 'image'],
      ['image/jpeg', 'image'],
      ['image/jpeg', 'image'],
      ['application/pdf', 'document'],
      ['audio/wav', 'audio'],
    ]);
    for (const image of result.media.slice(0, 3)) {
      expect(image.width).toBe(1600);
      expect(image.height).toBe(1000);
      expect(image.alt).not.toBe('');
      expect(Object.keys(image.sizes).length).toBeGreaterThan(0);
      const file = join(site.paths.uploads, image.url.replace(/^\/uploads\//, ''));
      const meta = await sharp(file).metadata();
      expect(meta.format).toBe('jpeg');
      expect(meta.exif).toBeUndefined();
    }
    const pdf = readFileSync(join(site.paths.uploads, (result.media[3]?.url ?? '').replace(/^\/uploads\//, '')), 'latin1');
    expect(pdf.startsWith('%PDF-1.4')).toBe(true);
    expect(pdf.trimEnd().endsWith('%%EOF')).toBe(true);
    // The temporary folder the files were written to is gone.
    expect(readdirSync(site.paths.tmp).filter((name) => name.startsWith('demo-'))).toEqual([]);
  });

  it('renders every page and post on the site without errors, with embeds as click-to-load placeholders', async () => {
    const htmlByTitle = new Map<string, string>();
    for (const post of [...result.pages, ...result.posts]) {
      const { html, errors } = await renderSite(post.doc, { media: mediaInfo, imageSources });
      expect(errors, post.title).toEqual([]);
      expect(html, post.title).not.toContain('<iframe');
      expect(html, post.title).not.toMatch(/\ssrc="https:\/\//);
      htmlByTitle.set(post.title, html);
    }
    const film = htmlByTitle.get('A short film for a slow morning') ?? '';
    expect(film).toContain('data-folio-embed-src="https://www.youtube-nocookie.com/embed/aqz-KE-bpKQ"');
    expect(film).toContain('<button type="button" data-folio-embed-load>Load video</button>');
    const visit = htmlByTitle.get('Visit us') ?? '';
    expect(visit).toContain('data-folio-embed-src="https://www.openstreetmap.org/export/embed.html?bbox=');
    expect(visit).toContain('Load map');
    const about = htmlByTitle.get('About us') ?? '';
    expect(about).toContain('<abbr title="value added tax">VAT</abbr>');
    expect(about).toMatch(/<img [^>]*src="\/uploads\//);
  });

  it('gives the front page and every published page and post exactly one h1 on the site (templates.md 2.5)', async () => {
    const published = [...result.pages, ...result.posts].filter((post) => post.status === 'published');
    const paths = new Set(['/', ...published.map((post) => post.link.replace(/^https?:\/\/[^/]+/, ''))]);
    expect(paths.size).toBeGreaterThanOrEqual(8);
    for (const path of paths) {
      // The link saved with Home is /home/, which now redirects to the front page.
      const res = await request(site.app).get(path).redirects(1);
      expect(res.status, path).toBe(200);
      expect(res.text.match(/<h1\b/g) ?? [], path).toHaveLength(1);
    }
    // Home has the full-width layout, which prints no page title: the cover heading is the h1.
    const front = await request(site.app).get('/');
    expect(front.text).toMatch(/<h1\b[^>]*>Bread, coffee and a seat by the water<\/h1>/);
  });

  it('reaches every published page and post from the front page, and every link on the way answers 200', async () => {
    const reached = await crawlSite(site.app, 'http://127.0.0.1:8123');
    const broken = [...reached].filter(([, status]) => status !== 200);
    expect(broken).toEqual([]);
    const [home, ...pages] = result.pages as [Post, ...Post[]];
    const published = [...pages, ...result.posts.filter((post) => post.status === 'published')];
    expect(published).toHaveLength(7);
    for (const post of published) expect([...reached.keys()], post.title).toContain(new URL(post.link).pathname);
    // Home is the front page, at /.
    expect(home.link).toMatch(/\/home\/$/);
    expect(reached.get('/')).toBe(200);
  });

  it('never skips a heading level on the way down (WCAG 1.3.1, axe heading-order)', async () => {
    const published = [...result.pages, ...result.posts].filter((post) => post.status === 'published');
    for (const path of ['/', ...published.map((post) => new URL(post.link).pathname)]) {
      const res = await request(site.app).get(path).redirects(1);
      expect(res.status, path).toBe(200);
      const levels = headingLevels(res.text);
      expect(levels[0], path).toBe(1);
      expect(skippedHeading(levels), `${path}: ${levels.join(' ')}`).toBeNull();
    }
  });

  it('adds nothing when the site already has users', async () => {
    const before = site.db.prepare('SELECT COUNT(*) AS n FROM posts').get();
    const again = await seedDemoAtStart({ db: site.db, config: site.config, log: site.log }, load);
    expect(again).toBeNull();
    expect(site.db.prepare('SELECT COUNT(*) AS n FROM posts').get()).toEqual(before);
    expect(site.db.prepare('SELECT COUNT(*) AS n FROM users').get()).toEqual({ n: 5 });
  });

  it('never logs the password', () => {
    const text = JSON.stringify(site.log.records);
    expect(text).not.toContain(TEST_DEMO_PASSWORD);
    expect(text).toContain('demo content added');
  });
});

describe('the demo seed refuses', () => {
  it('to run without FOLIO_DEMO', async () => {
    const site = await makeDemoSite({ FOLIO_DEMO: '0' });
    try {
      let loaded = false;
      const out = await seedDemoAtStart({ db: site.db, config: site.config, log: site.log }, async () => {
        loaded = true;
        return load();
      });
      expect(out).toBeNull();
      expect(loaded).toBe(false);
      expect(site.db.prepare('SELECT COUNT(*) AS n FROM users').get()).toEqual({ n: 0 });
    } finally {
      site.close();
    }
  });

  it('a common password before it writes anything', async () => {
    const site = await makeDemoSite({ FOLIO_DEMO_PASSWORD: 'qwertyuiop' });
    try {
      await expect(seedDemoAtStart({ db: site.db, config: site.config, log: site.log }, load)).rejects.toThrow(
        /FOLIO_DEMO_PASSWORD is not accepted as a password \(too common\)/,
      );
      expect(site.db.prepare('SELECT COUNT(*) AS n FROM users').get()).toEqual({ n: 0 });
      expect(site.db.prepare('SELECT COUNT(*) AS n FROM media').get()).toEqual({ n: 0 });
    } finally {
      site.close();
    }
  });

  it('with a message naming the build when the seed is not built', async () => {
    await expect(loadDemoModule(new URL('../../demo/missing/demo.js', import.meta.url))).rejects.toThrow(/not built .*npm run build/);
  });
});

describe('the demo sources', () => {
  const sources = readdirSync(DEMO_DIR)
    .filter((name) => name.endsWith('.ts'))
    .map((name) => ({ name, text: readFileSync(new URL(name, DEMO_DIR), 'utf8') }));

  it('hold no IP addresses and no email address outside home.example.net', () => {
    expect(sources.map((s) => s.name).sort()).toEqual(['art.ts', 'blocks.ts', 'content.ts', 'demo.ts']);
    for (const { name, text } of sources) {
      const addresses = [...text.matchAll(/\b\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\b/g)].map((m) => m[0]);
      expect(addresses.filter((ip) => ip !== '0.0.0.0'), name).toEqual([]);
      for (const m of text.matchAll(/[\w.+-]+@([\w-]+(?:\.[\w-]+)+)/g)) expect(m[1], `${name}: ${m[0]}`).toBe('home.example.net');
    }
  });

  it('have no em dashes or TODO markers', () => {
    for (const { name, text } of sources) {
      expect(text, name).not.toContain('\u2014');
      expect(text, name).not.toMatch(/\bTODO\b|\bFIXME\b/);
    }
  });
});

describe('the API sees the demo site', () => {
  let site: TestSite;
  beforeAll(async () => {
    site = await makeDemoSite();
    await seedDemoAtStart({ db: site.db, config: site.config, log: site.log }, load);
  }, 60_000);
  afterAll(() => site.close());

  it('reports the site installed and lists the demo pages and posts to the editor', async () => {
    expect((await request(site.app).get('/api/v1/install/status')).body).toEqual({ installed: true });
    expect((await request(site.app).get('/install')).status).toBe(404);
    const { agent } = await signIn(site, DEMO_ACCOUNTS.editor.login, TEST_DEMO_PASSWORD);
    const pages = await agent.get('/api/v1/posts?type=page');
    expect(pages.status).toBe(200);
    const titles = (pages.body as { items: Array<{ title: string }> }).items.map((p) => p.title).sort();
    expect(titles).toEqual(['About us', 'Home', 'Journal', 'Visit us']);
    const media = await agent.get('/api/v1/media');
    expect(media.status).toBe(200);
  });
});
