// Demo content on an installed site (PLAN 13.2, 13.9): `folio demo` and the wizard's "Load demo posts" add the
// media, pages and posts of the seed once, written by the first administrator, with no account and no password.
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as demoModule from '../../demo/demo.js';
import { formatSetupCode, ensureSetupCode } from '../../src/auth/setup-code.js';
import { demoCommand } from '../../src/cli/demo.js';
import { runCli } from '../../src/cli/run.js';
import { getOption } from '../../src/db/options.js';
import { appPaths, restrictUmask } from '../../src/paths.js';
import { DEMO_CONTENT_OPTION } from '../../src/runtime/demo.js';
import { ADMIN_PASSWORD, hiddenField, installSite, type TestSite } from '../support.js';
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

  it('adds the demo pages, posts and media by the first administrator, once', async () => {
    site = await makeDemoSite({ FOLIO_DEMO: '0' });
    const admin = await installSite(site);
    const options = snapshot(site);
    const users = site.db.prepare('SELECT id, login, password_hash FROM users ORDER BY id').all();

    const first = await runDemo(site);
    expect(first.code).toBe(0);
    expect(first.out).toMatch(/^Added 4 pages, 5 posts and \d+ media files by demo\.$/m);
    expect(first.out).toContain('The front page and the other settings are unchanged.');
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

    // No account, no password, no other option.
    expect(site.db.prepare('SELECT id, login, password_hash FROM users ORDER BY id').all()).toEqual(users);
    expect(snapshot(site)).toEqual(options);
    expect(typeof getOption(site.db, DEMO_CONTENT_OPTION, null)).toBe('number');

    const second = await runDemo(site);
    expect(second.code).toBe(0);
    expect(second.out).toMatch(/^Demo content was added on \d{4}-\d{2}-\d{2} \d{2}:\d{2} \(UTC\)\. Nothing was added\.$/);
    expect(count(site, 'SELECT COUNT(*) AS n FROM posts')).toBe(9);
    expect(count(site, 'SELECT COUNT(*) AS n FROM media')).toBe(media);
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
    const group = (slug: string) =>
      (site?.db.prepare("SELECT translation_group AS g FROM posts WHERE type = 'page' AND slug = ?").get(slug) as { g: string }).g;
    expect(getOption(site.db, 'front_page')).toBe('page');
    expect(getOption(site.db, 'front_page_group')).toBe(group('home'));
    expect(getOption(site.db, 'posts_page_group')).toBe(group('journal'));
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
