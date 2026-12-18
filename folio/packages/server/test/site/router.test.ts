// The site routes of PLAN 8.2: the home page, singles, pages, archives, search, redirects and the themed 404.
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setOption } from '../../src/db/options.js';
import { addAction } from '../../src/runtime/hooks.js';
import { doc, heading, paragraph, pathOf, siteFixture, type SiteFixture } from './helpers.js';

let f: SiteFixture;

beforeEach(async () => {
  f = await siteFixture();
});
afterEach(() => f.close());

describe('home page', () => {
  it('lists the latest published posts on a fresh site', async () => {
    await f.save({ title: 'Harbour days', doc: doc(heading('Morning'), paragraph('The ferry left at seven.')) });
    await f.save({ title: 'Kept back', status: 'draft' });
    const res = await request(f.app).get('/');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/^text\/html/);
    expect(res.text).toContain('Harbour days');
    expect(res.text).not.toContain('Kept back');
    expect(res.text).toContain('<title>Harbour Notes - Notes from the quay</title>');
  });

  it('says so when there are no posts yet', async () => {
    const res = await request(f.app).get('/');
    expect(res.status).toBe(200);
    expect(res.text).toContain('Nothing here yet.');
  });

  it('pages the list: /page/2/ exists only when there are more posts, /page/1/ goes home', async () => {
    setOption(f.site.db, 'posts_per_page', 2);
    for (const title of ['One', 'Two', 'Three']) await f.save({ title });
    const first = await request(f.app).get('/');
    expect(first.text).toContain('href="/page/2/"');
    expect(first.text).toContain('rel="next"');
    const second = await request(f.app).get('/page/2/');
    expect(second.status).toBe(200);
    expect(second.text).toContain('One');
    expect(second.text).toContain('rel="prev"');
    expect((await request(f.app).get('/page/3/')).status).toBe(404);
    const one = await request(f.app).get('/page/1/');
    expect(one.status).toBe(301);
    expect(one.headers['location']).toBe('/');
  });
});

describe('singles and pages', () => {
  it('serves a post at its permalink and 301s the other slash form and a wrong date', async () => {
    const saved = await f.save({ title: 'Harbour days' });
    const path = pathOf(saved);
    expect(path).toMatch(/^\/\d{4}\/\d{2}\/harbour-days\/$/);
    const res = await request(f.app).get(path);
    expect(res.status).toBe(200);
    expect(res.text).toContain('<h1 class="entry-title">Harbour days</h1>');
    const bare = await request(f.app).get(path.slice(0, -1));
    expect(bare.status).toBe(301);
    expect(bare.headers['location']).toBe(path);
    const wrong = await request(f.app).get('/1999/01/harbour-days/');
    expect(wrong.status).toBe(301);
    expect(wrong.headers['location']).toBe(path);
  });

  it('walks page paths through their parents', async () => {
    const about = await f.save({ type: 'page', title: 'About' });
    const team = await f.save({ type: 'page', title: 'Team', parentId: about.post.id });
    expect(pathOf(team)).toBe('/about/team/');
    const res = await request(f.app).get('/about/team/');
    expect(res.status).toBe(200);
    expect(res.text).toContain('<h1 class="entry-title">Team</h1>');
    expect((await request(f.app).get('/team/')).status).toBe(404);
  });

  it('hides drafts and private posts from visitors, and ?p= goes to the permalink', async () => {
    const draft = await f.save({ title: 'Not yet', status: 'draft' });
    const priv = await f.save({ title: 'Only us', status: 'private' });
    const pub = await f.save({ title: 'Out now' });
    expect((await request(f.app).get(`/?p=${draft.post.id}`)).status).toBe(404);
    expect((await request(f.app).get(pathOf(priv))).status).toBe(404);
    const p = await request(f.app).get(`/?p=${pub.post.id}`);
    expect(p.status).toBe(301);
    expect(p.headers['location']).toBe(pathOf(pub));
    expect((await request(f.app).get('/?p=abc')).status).toBe(404);
  });

  it('301s an old path to the post after its slug changed', async () => {
    const saved = await f.save({ title: 'First name' });
    const oldPath = pathOf(saved);
    const renamed = await f.save({ id: saved.post.id, title: 'First name', slug: 'second-name' } as never);
    const res = await request(f.app).get(oldPath);
    expect(res.status).toBe(301);
    expect(res.headers['location']).toBe(pathOf(renamed));
  });
});

describe('front page and posts page', () => {
  it('shows the chosen page at / and 301s its own URL there; the posts page lists posts', async () => {
    const home = await f.save({ type: 'page', title: 'Welcome', doc: doc(paragraph('Hello from the quay.')) });
    const blog = await f.save({ type: 'page', title: 'Journal' });
    await f.save({ title: 'Harbour days' });
    setOption(f.site.db, 'front_page', 'page');
    setOption(f.site.db, 'front_page_group', home.post.translationGroup);
    setOption(f.site.db, 'posts_page_group', blog.post.translationGroup);
    const front = await request(f.app).get('/');
    expect(front.status).toBe(200);
    expect(front.text).toContain('Hello from the quay.');
    expect(front.text).not.toContain('Harbour days');
    const own = await request(f.app).get('/welcome/');
    expect(own.status).toBe(301);
    expect(own.headers['location']).toBe('/');
    const posts = await request(f.app).get('/journal/');
    expect(posts.status).toBe(200);
    expect(posts.text).toContain('<h1 class="archive-title">Journal</h1>');
    expect(posts.text).toContain('Harbour days');
  });
});

describe('archives and search', () => {
  it('has author, date and category archives', async () => {
    await f.save({ title: 'Harbour days' });
    const year = new Date().getUTCFullYear();
    const author = await request(f.app).get('/author/keeper/');
    expect(author.status).toBe(200);
    expect(author.text).toContain('Posts by Ada Lindqvist');
    expect(author.text).toContain('Harbour days');
    const date = await request(f.app).get(`/${year}/`);
    expect(date.status).toBe(200);
    expect(date.text).toContain(`Posts from ${year}`);
    expect((await request(f.app).get(`/${year}/13/`)).status).toBe(404);
    const category = await request(f.app).get('/category/uncategorized/');
    expect(category.status).toBe(200);
    expect(category.text).toContain('Harbour days');
    expect((await request(f.app).get('/author/nobody-here/')).status).toBe(404);
  });

  it('searches with ?s= and /search/<terms>/, noindex', async () => {
    await f.save({ title: 'Harbour days', doc: doc(paragraph('The ferry left at seven.')) });
    await f.save({ title: 'Inland', doc: doc(paragraph('Fields and barns.')) });
    const res = await request(f.app).get('/?s=ferry');
    expect(res.status).toBe(200);
    expect(res.text).toContain('Harbour days');
    expect(res.text).not.toContain('>Inland<');
    expect(res.text).toContain('<meta name="robots" content="noindex">');
    expect(res.text).toContain('value="ferry"');
    const path = await request(f.app).get('/search/barns/');
    expect(path.text).toContain('Inland');
    const none = await request(f.app).get('/?s=zebra');
    expect(none.text).toContain('Nothing matched your search.');
  });
});

describe('redirect safety', () => {
  it('never redirects to another host through a doubled slash or a backslash', async () => {
    for (const path of ['//evil.test', '//evil.test/x', '/%5Cevil.test', '/\\evil.test']) {
      const res = await request(f.app).get(path);
      const location = String(res.headers['location'] ?? '');
      expect(location.startsWith('//') || location.startsWith('/\\'), `${path} -> ${location}`).toBe(false);
      expect(location).not.toMatch(/^https?:/);
    }
  });
});

describe('menus', () => {
  it('writes the menu of a location and drops javascript: URLs', async () => {
    const page = await f.save({ type: 'page', title: 'About' });
    const now = Date.now();
    const group = '0b6f8a8e-9c3d-4f3e-a1b2-c3d4e5f60718';
    const menu = f.site.db
      .prepare("INSERT INTO menus (name, slug, lang, translation_group, created_at, updated_at) VALUES ('Main', 'main', 'en', ?, ?, ?)")
      .run(group, now, now);
    const add = f.site.db.prepare('INSERT INTO menu_items (menu_id, parent_id, position, kind, post_group, url, label) VALUES (?, NULL, ?, ?, ?, ?, ?)');
    add.run(menu.lastInsertRowid, 0, 'home', null, '', 'Home');
    add.run(menu.lastInsertRowid, 1, 'post', page.post.translationGroup, '', '');
    add.run(menu.lastInsertRowid, 2, 'custom', null, 'javascript:alert(1)', 'Bad');
    setOption(f.site.db, 'menu_locations', { primary: group });
    const res = await request(f.app).get('/about/');
    expect(res.text).toContain('aria-label="Main menu"');
    expect(res.text).toMatch(/<a href="\/about\/" aria-current="page">About<\/a>/);
    expect(res.text).toContain('>Bad</a>');
    expect(res.text).not.toContain('javascript:');
  });
});

describe('other routes', () => {
  it('sends /login to the admin login', async () => {
    const res = await request(f.app).get('/login');
    expect(res.status).toBe(302);
    expect(res.headers['location']).toBe('/admin/login');
  });

  it('answers unknown paths with the theme 404 after site.not_found', async () => {
    const seen: string[] = [];
    addAction('site.not_found', (p) => {
      seen.push(p.path);
    });
    const res = await request(f.app).get('/no-such-place/');
    expect(res.status).toBe(404);
    expect(res.text).toContain('<h1 class="entry-title">Page not found</h1>');
    expect(res.text).toContain('class="site-skip"');
    expect(seen).toEqual(['/no-such-place/']);
  });

  it('leaves the API, the admin and the install routes alone', async () => {
    expect((await request(f.app).get('/api/v1/nothing')).headers['content-type']).toMatch(/json/);
    expect((await request(f.app).get('/_folio/nothing.css')).text).not.toContain('site-skip');
  });

  it('serves the theme tokens CSS, immutable when the hash matches', async () => {
    const home = await request(f.app).get('/');
    const href = /href="(\/_folio\/theme\.css\?v=[0-9a-f]+)"/.exec(home.text)?.[1];
    expect(href).toBeDefined();
    const css = await request(f.app).get(href ?? '');
    expect(css.status).toBe(200);
    expect(css.headers['content-type']).toMatch(/text\/css/);
    expect(css.headers['cache-control']).toContain('immutable');
    expect(css.text).toContain('--fo-color-accent:');
    const stale = await request(f.app).get('/_folio/theme.css?v=0000');
    expect(stale.headers['cache-control']).not.toContain('immutable');
  });
});
