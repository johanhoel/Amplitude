// Demo content on an installed site (PLAN 13.2, 13.9): `folio demo` and the wizard's "Load demo posts" add the
// media, pages and posts of the seed once, written by the first administrator, with no account and no password.
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as demoModule from '../../demo/demo.js';
import { formatSetupCode, ensureSetupCode } from '../../src/auth/setup-code.js';
import { usageText } from '../../src/cli/commands.js';
import { demoCommand } from '../../src/cli/demo.js';
import { runCli } from '../../src/cli/run.js';
import { createApp } from '../../src/app.js';
import { runSavePipeline } from '../../src/content/save.js';
import { getOption, setOption } from '../../src/db/options.js';
import { appPaths, restrictUmask } from '../../src/paths.js';
import { DEMO_CONTENT_OPTION } from '../../src/runtime/demo.js';
import { initRuntime } from '../../src/runtime/start.js';
import { ADMIN_PASSWORD, hiddenField, installSite, type TestSite } from '../support.js';
import { coreRegistry } from '../embeds/render-ctx.js';
import { crawlSite, makeDemoSite } from './helpers.js';

const load = async () => ({ seedDemo: demoModule.seedDemo, addDemoContent: demoModule.addDemoContent });

// The wizard imports loadDemoModule, which reads the build; here it hands over the TypeScript sources instead.
vi.mock('../../src/runtime/demo.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/runtime/demo.js')>();
  const loadSources = async () => {
    const mod = await import('../../demo/demo.js');
    return { seedDemo: mod.seedDemo, addDemoContent: mod.addDemoContent };
  };
  return { ...actual, loadDemoModule: loadSources };
});

let site: TestSite | undefined;
afterEach(() => site?.close());

interface Run {
  code: number;
  out: string;
  err: string;
}

async function runDemo(target: TestSite, args: string[] = []): Promise<Run> {
  const out: string[] = [];
  const err: string[] = [];
  const io = { out: (t: string) => out.push(t), err: (t: string) => err.push(t), readStdin: async () => '' };
  const code = await demoCommand(load).run(args, { config: target.config, paths: target.paths, io });
  return { code, out: out.join('\n'), err: err.join('\n') };
}

function count(target: TestSite, sql: string): number {
  return (target.db.prepare(sql).get() as { n: number }).n;
}

function snapshot(target: TestSite): Record<string, unknown> {
  const rows = target.db.prepare("SELECT name, value FROM options WHERE name <> ? ORDER BY name").all(DEMO_CONTENT_OPTION);
  return Object.fromEntries((rows as Array<{ name: string; value: string }>).map((r) => [r.name, r.value]));
}

/** The translation group of the page with this slug. */
function pageGroup(target: TestSite, slug: string): string {
  return (target.db.prepare("SELECT translation_group AS g FROM posts WHERE type = 'page' AND slug = ?").get(slug) as { g: string }).g;
}

/**
 * The site's front page, from an app built again on the test's database: the command opens its own database,
 * hands it to the runtime and closes it when it ends.
 */
async function frontPage(target: TestSite): Promise<request.Response> {
  initRuntime({ db: target.db, config: target.config, log: target.log });
  const app = createApp({ db: target.db, config: target.config, log: target.log, registry: coreRegistry() });
  return request(app).get('/');
}

/** The three reading settings of 5.4 that say what the front page shows. */
function reading(target: TestSite): Record<string, unknown> {
  return {
    front_page: getOption(target.db, 'front_page'),
    front_page_group: getOption(target.db, 'front_page_group'),
    posts_page_group: getOption(target.db, 'posts_page_group'),
  };
}

describe('folio demo', () => {
  it('refuses a site that is not installed, with exit 1', async () => {
    site = await makeDemoSite({ FOLIO_DEMO: '0' });
    let loaded = false;
    const res = await demoCommand(async () => {
      loaded = true;
      return load();
    }).run([], { config: site.config, paths: site.paths, io: { out: () => {}, err: () => {}, readStdin: async () => '' } });
    expect(res).toBe(1);
    expect(loaded).toBe(false);

    const err: string[] = [];
    const code = await runCli(['demo'], { out: () => {}, err: (t) => err.push(t), readStdin: async () => '' }, { FOLIO_DATA_DIR: site.dir });
    expect(code).toBe(1);
    expect(err.join('\n')).toContain('Folio is not installed yet. Finish the install wizard first, then run folio demo.');
    expect(count(site, 'SELECT COUNT(*) AS n FROM posts')).toBe(0);
    expect((await runDemo(site, ['--force'])).code).toBe(2);
  });

  it('adds the demo pages, posts and media by the first administrator, once, with Home as the front page', async () => {
    site = await makeDemoSite({ FOLIO_DEMO: '0' });
    const admin = await installSite(site);
    const options = snapshot(site);
    const users = site.db.prepare('SELECT id, login, password_hash FROM users ORDER BY id').all();
    expect(reading(site)).toEqual({ front_page: 'posts', front_page_group: null, posts_page_group: null });

    const first = await runDemo(site);
    expect(first.code).toBe(0);
    expect(first.out).toMatch(/^Added 4 pages, 5 posts and \d+ media files by demo\.$/m);
    expect(first.out).toContain('Home is now the front page and Journal the posts page. No other setting changed.');
    expect(first.out).toMatch(/^ {2}page {2}About us {2}http:\/\/127\.0\.0\.1\/about\/$/m);
    expect(first.out).toMatch(/^ {2}post {2}Notes for the winter menu {2}\(pending\)$/m);

    const posts = site.db.prepare('SELECT type, author_id, lang FROM posts').all() as Array<{ type: string; author_id: number; lang: string }>;
    expect(posts.filter((p) => p.type === 'page')).toHaveLength(4);
    expect(posts.filter((p) => p.type === 'post')).toHaveLength(5);
    expect(new Set(posts.map((p) => p.author_id))).toEqual(new Set([admin.id]));
    expect(new Set(posts.map((p) => p.lang))).toEqual(new Set(['en']));
    const media = count(site, 'SELECT COUNT(*) AS n FROM media');
    expect(media).toBeGreaterThan(0);
    expect(count(site, `SELECT COUNT(*) AS n FROM media WHERE author_id <> ${admin.id}`)).toBe(0);

    // The site had no front page of its own, so it is now the demo Home with Journal as the posts page, as after
    // the wizard's "Load demo posts": the base theme has no menu until phase 2, and / is the only way in.
    expect(reading(site)).toEqual({ front_page: 'page', front_page_group: pageGroup(site, 'home'), posts_page_group: pageGroup(site, 'journal') });
    const home = await frontPage(site);
    expect(home.status).toBe(200);
    expect(home.text).toContain('Bread, coffee and a seat by the water');

    // No account, no password, no other option.
    expect(site.db.prepare('SELECT id, login, password_hash FROM users ORDER BY id').all()).toEqual(users);
    const { front_page: _f, front_page_group: _g, posts_page_group: _p, ...rest } = snapshot(site);
    expect(rest).toEqual(options);
    expect(typeof getOption(site.db, DEMO_CONTENT_OPTION, null)).toBe('number');

    // A second run changes nothing, not even a front page the owner switched back to the posts list since.
    const after = snapshot(site);
    const second = await runDemo(site);
    expect(second.code).toBe(0);
    expect(second.out).toMatch(/^Demo content was added on \d{4}-\d{2}-\d{2} \d{2}:\d{2} \(UTC\)\. Nothing was added\.$/);
    expect(count(site, 'SELECT COUNT(*) AS n FROM posts')).toBe(9);
    expect(count(site, 'SELECT COUNT(*) AS n FROM media')).toBe(media);
    expect(snapshot(site)).toEqual(after);
    for (const name of ['front_page', 'front_page_group', 'posts_page_group']) site.db.prepare('DELETE FROM options WHERE name = ?').run(name);
    const before = snapshot(site);
    // An older demo site: the list of posts is the front page. The run names the flag that changes that.
    expect((await runDemo(site)).out.split('\n')).toEqual([
      expect.stringMatching(/^Demo content was added on .* Nothing was added\.$/),
      'The front page and the posts page stay as they are. Run folio demo --front-page to use Home and Journal instead.',
    ]);
    expect(snapshot(site)).toEqual(before);
    expect(reading(site)).toEqual({ front_page: 'posts', front_page_group: null, posts_page_group: null });
  }, 60_000);

  it('leaves a front page or posts page the owner chose alone', async () => {
    site = await makeDemoSite({ FOLIO_DEMO: '0' });
    const admin = await installSite(site);
    const { post: own } = await runSavePipeline({ type: 'page', lang: 'en', title: 'Welcome', slug: 'welcome', status: 'published' }, admin);
    setOption(site.db, 'front_page', 'page');
    setOption(site.db, 'front_page_group', own.translationGroup);
    const options = snapshot(site);

    const res = await runDemo(site);
    expect(res.code).toBe(0);
    expect(res.out).toMatch(/^Added 4 pages, 5 posts and \d+ media files by demo\.$/m);
    expect(res.out).toContain('The site already has its own front page, so the front page, the posts page and the other settings are unchanged.');
    expect(snapshot(site)).toEqual(options);
    expect(reading(site)).toEqual({ front_page: 'page', front_page_group: own.translationGroup, posts_page_group: null });
    const front = await frontPage(site);
    expect(front.status).toBe(200);
    expect(front.text).toContain('<h1 class="entry-title">Welcome</h1>');
  }, 60_000);

  it('counts a posts page of its own as the owner\'s choice too', async () => {
    site = await makeDemoSite({ FOLIO_DEMO: '0' });
    const admin = await installSite(site);
    const { post: news } = await runSavePipeline({ type: 'page', lang: 'en', title: 'News', slug: 'news', status: 'published' }, admin);
    setOption(site.db, 'posts_page_group', news.translationGroup);

    const res = await runDemo(site);
    expect(res.code).toBe(0);
    expect(reading(site)).toEqual({ front_page: 'posts', front_page_group: null, posts_page_group: news.translationGroup });
  }, 60_000);

  it('writes as the first administrator who can sign in', async () => {
    site = await makeDemoSite({ FOLIO_DEMO: '0' });
    const first = await installSite(site);
    site.db
      .prepare(
        "INSERT INTO users (login, email, display_name, nicename, role, created_at) VALUES ('second', 'second@example.com', 'Second', 'second', 'administrator', 0)",
      )
      .run();
    site.db.prepare('UPDATE users SET disabled_at = 1 WHERE id = ?').run(first.id);
    const res = await runDemo(site);
    expect(res.code).toBe(0);
    expect(res.out).toContain('media files by second.');
  }, 60_000);
});

describe('folio demo --front-page', () => {
  it('makes Home the front page and Journal the posts page on a site the demo was added to before, adding nothing', async () => {
    site = await makeDemoSite({ FOLIO_DEMO: '0' });
    await installSite(site);
    expect((await runDemo(site)).code).toBe(0);
    // What the first `folio demo` left on a test site: the list of posts as the front page.
    for (const name of ['front_page', 'front_page_group', 'posts_page_group']) site.db.prepare('DELETE FROM options WHERE name = ?').run(name);
    const posts = count(site, 'SELECT COUNT(*) AS n FROM posts');
    const media = count(site, 'SELECT COUNT(*) AS n FROM media');
    const { front_page: _f, front_page_group: _g, posts_page_group: _p, ...options } = snapshot(site);

    const res = await runDemo(site, ['--front-page']);
    expect(res.code, res.err).toBe(0);
    expect(res.out.split('\n')).toEqual([
      expect.stringMatching(/^Demo content was added on \d{4}-\d{2}-\d{2} \d{2}:\d{2} \(UTC\)\. Nothing was added\.$/),
      'The front page was the list of latest posts and is now Home (http://127.0.0.1/).',
      'The posts page was not set and is now Journal (http://127.0.0.1/journal/).',
      'No other setting changed.',
    ]);
    expect(reading(site)).toEqual({ front_page: 'page', front_page_group: pageGroup(site, 'home'), posts_page_group: pageGroup(site, 'journal') });
    expect(count(site, 'SELECT COUNT(*) AS n FROM posts')).toBe(posts);
    expect(count(site, 'SELECT COUNT(*) AS n FROM media')).toBe(media);
    const { front_page: _f2, front_page_group: _g2, posts_page_group: _p2, ...rest } = snapshot(site);
    expect(rest).toEqual(options);
    const home = await frontPage(site);
    expect(home.status).toBe(200);
    expect(home.text).toContain('Bread, coffee and a seat by the water');

    const again = await runDemo(site, ['--front-page']);
    expect(again.code).toBe(0);
    expect(again.out).toContain('Home was already the front page and Journal the posts page. Nothing changed.');
    expect(count(site, 'SELECT COUNT(*) AS n FROM posts')).toBe(posts);
  }, 60_000);

  it('adds the demo once and replaces a front page and posts page the owner chose', async () => {
    site = await makeDemoSite({ FOLIO_DEMO: '0' });
    const admin = await installSite(site);
    const { post: own } = await runSavePipeline({ type: 'page', lang: 'en', title: 'Welcome', slug: 'welcome', status: 'published' }, admin);
    const { post: news } = await runSavePipeline({ type: 'page', lang: 'en', title: 'News', slug: 'news', status: 'published' }, admin);
    setOption(site.db, 'front_page', 'page');
    setOption(site.db, 'front_page_group', own.translationGroup);
    setOption(site.db, 'posts_page_group', news.translationGroup);

    const res = await runDemo(site, ['--front-page']);
    expect(res.code, res.err).toBe(0);
    expect(res.out).toMatch(/^Added 4 pages, 5 posts and \d+ media files by demo\.$/m);
    expect(res.out).toContain('The front page was the page "Welcome" and is now Home (http://127.0.0.1/).');
    expect(res.out).toContain('The posts page was the page "News" and is now Journal (http://127.0.0.1/journal/).');
    expect(reading(site)).toEqual({ front_page: 'page', front_page_group: pageGroup(site, 'home'), posts_page_group: pageGroup(site, 'journal') });
    expect(count(site, "SELECT COUNT(*) AS n FROM posts WHERE type = 'page'")).toBe(6);
    expect(count(site, "SELECT COUNT(*) AS n FROM posts WHERE type = 'post'")).toBe(5);

    // A plain run afterwards adds nothing and leaves the two settings as they are.
    expect((await runDemo(site)).out).toContain('Nothing was added.');
    expect(count(site, 'SELECT COUNT(*) AS n FROM posts')).toBe(11);
  }, 60_000);

  it('changes nothing and exits 1 when the demo Home or Journal is gone', async () => {
    site = await makeDemoSite({ FOLIO_DEMO: '0' });
    await installSite(site);
    expect((await runDemo(site)).code).toBe(0);
    for (const name of ['front_page', 'front_page_group', 'posts_page_group']) site.db.prepare('DELETE FROM options WHERE name = ?').run(name);
    site.db.prepare("UPDATE posts SET status = 'trash', trashed_at = 1 WHERE type = 'page' AND slug = 'journal'").run();
    const before = snapshot(site);

    const res = await runDemo(site, ['--front-page']);
    expect(res.code).toBe(1);
    expect(res.err).toContain('The demo Home and Journal were not found: there is no published page with the slug home or journal.');
    expect(snapshot(site)).toEqual(before);
    expect(reading(site)).toEqual({ front_page: 'posts', front_page_group: null, posts_page_group: null });
  }, 60_000);

  it('is the only option, and the help names it', async () => {
    site = await makeDemoSite({ FOLIO_DEMO: '0' });
    await installSite(site);
    const wrong = await runDemo(site, ['--front-page', '--force']);
    expect(wrong.code).toBe(2);
    expect(wrong.err).toBe('Usage: folio demo [--front-page]');
    expect(count(site, 'SELECT COUNT(*) AS n FROM posts')).toBe(0);
    expect(usageText()).toContain('  folio demo [--front-page]');
  });
});

describe('the wizard\'s "Load demo posts"', () => {
  it('installs the site, then adds the same content by the new administrator, with Home as the front page', async () => {
    site = await makeDemoSite({ FOLIO_DEMO: '0' });
    const code = ensureSetupCode(site.db, site.paths.setupCodeFile, { log: site.log, installUrl: 'http://127.0.0.1:8123/install' }) ?? '';
    const agent = request.agent(site.app);
    const start = await agent.get('/install');
    await agent.post('/install').type('form').send({ _token: hiddenField(start.text, '_token'), lang: 'en', code: formatSetupCode(code) });
    const form = await agent.get('/install/site?lang=en');
    expect(form.text).toMatch(/<input type="checkbox" id="demo" name="demo" value="1">/);
    expect(form.text).toContain('Adds four pages and five posts about a small bakery');
    const done = await agent
      .post('/install/site')
      .type('form')
      .send({
        _token: hiddenField(form.text, '_token'),
        lang: 'en',
        siteTitle: 'Corner Bakery',
        tagline: '',
        language: 'en',
        timezone: 'UTC',
        login: 'baker',
        email: 'baker@example.com',
        displayName: 'The Baker',
        password: ADMIN_PASSWORD,
        demo: '1',
      });
    expect(done.status).toBe(303);

    const authors = site.db.prepare('SELECT DISTINCT u.login FROM posts p JOIN users u ON u.id = p.author_id').all();
    expect(authors).toEqual([{ login: 'baker' }]);
    expect(count(site, "SELECT COUNT(*) AS n FROM posts WHERE type = 'page'")).toBe(4);
    expect(count(site, "SELECT COUNT(*) AS n FROM posts WHERE type = 'post'")).toBe(5);
    expect(count(site, 'SELECT COUNT(*) AS n FROM users')).toBe(1);
    expect(getOption(site.db, 'site_title')).toBe('Corner Bakery');
    // The site is new, so the demo Home is the front page and Journal the posts page, as in the demo seed: the
    // base theme has no menu until phase 2, and without them no link on the site leads to the four pages.
    expect(reading(site)).toEqual({ front_page: 'page', front_page_group: pageGroup(site, 'home'), posts_page_group: pageGroup(site, 'journal') });
    const reached = await crawlSite(site.app, String(getOption(site.db, 'site_url')));
    expect([...reached].filter(([, status]) => status !== 200)).toEqual([]);
    const published = site.db.prepare("SELECT type, slug FROM posts WHERE status = 'published' AND slug <> 'home'").all() as Array<{
      type: string;
      slug: string;
    }>;
    expect(published).toHaveLength(7);
    const paths = [...reached.keys()];
    for (const { type, slug } of published) {
      expect(
        paths.some((path) => (type === 'page' ? path === `/${slug}/` : path.endsWith(`/${slug}/`))),
        slug,
      ).toBe(true);
    }

    const again = await runDemo(site);
    expect(again.out).toContain('Nothing was added.');
  }, 60_000);

  it('installs the site without them when the box is not ticked', async () => {
    site = await makeDemoSite({ FOLIO_DEMO: '0' });
    const code = ensureSetupCode(site.db, site.paths.setupCodeFile, { log: site.log, installUrl: 'http://127.0.0.1:8123/install' }) ?? '';
    const agent = request.agent(site.app);
    const start = await agent.get('/install');
    await agent.post('/install').type('form').send({ _token: hiddenField(start.text, '_token'), lang: 'en', code: formatSetupCode(code) });
    const form = await agent.get('/install/site?lang=en');
    const done = await agent.post('/install/site').type('form').send({
      _token: hiddenField(form.text, '_token'),
      lang: 'en',
      siteTitle: 'Corner Bakery',
      language: 'en',
      timezone: 'UTC',
      login: 'baker',
      email: 'baker@example.com',
      displayName: 'The Baker',
      password: ADMIN_PASSWORD,
    });
    expect(done.status).toBe(303);
    expect(count(site, 'SELECT COUNT(*) AS n FROM posts')).toBe(0);
    expect(getOption(site.db, DEMO_CONTENT_OPTION, null)).toBeNull();
  });
});

/** Every folder and file under `dir`, with its permission bits. */
function modesUnder(dir: string): Array<{ path: string; mode: number }> {
  const out: Array<{ path: string; mode: number }> = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    const stat = statSync(path);
    out.push({ path, mode: stat.mode & 0o777 });
    if (stat.isDirectory()) out.push(...modesUnder(path));
  }
  return out;
}

const cliEntry = join(appPaths.root, 'packages', 'server', 'dist', 'cli.js');
const cliBuilt = existsSync(cliEntry) && existsSync(join(appPaths.root, 'packages', 'server', 'demo', 'dist', 'demo.js'));

describe('the umask of the folio command', () => {
  it('masks the group and other write bits and keeps a stricter mask', () => {
    const saved = process.umask(0);
    try {
      expect(restrictUmask()).toBe(0o022);
      expect(process.umask(0o077)).toBe(0o022);
      expect(restrictUmask()).toBe(0o077);
      expect(process.umask(0o002)).toBe(0o077);
      expect(restrictUmask()).toBe(0o022);
    } finally {
      process.umask(saved);
    }
  });

  // `docker exec <container> folio demo` starts the command with umask 0000 on some runtimes (runc 1.5.3).
  it.skipIf(!cliBuilt)('writes no group- or world-writable upload when started with umask 0000 (needs npm run build)', async () => {
    site = await makeDemoSite({ FOLIO_DEMO: '0' });
    await installSite(site);
    const base = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('FOLIO_')));
    const run = spawnSync('/bin/sh', ['-c', 'umask 0000 && exec "$0" "$1" demo', process.execPath, cliEntry], {
      env: { ...base, FOLIO_DATA_DIR: site.dir, FOLIO_LOG_LEVEL: 'error' },
      encoding: 'utf8',
    });
    expect(run.status, run.stderr).toBe(0);
    expect(run.stdout).toMatch(/^Added 4 pages, 5 posts and \d+ media files by /m);
    const written = modesUnder(site.paths.uploads);
    expect(written.length).toBeGreaterThan(5);
    expect(written.filter(({ mode }) => (mode & 0o022) !== 0)).toEqual([]);
  }, 60_000);
});
