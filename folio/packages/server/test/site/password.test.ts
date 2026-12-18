// Password-protected posts (PLAN 8.3 step 1, 14.3) and previews (12.11).
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createPreviewToken } from '../../src/content/preview.js';
import { getPostRow } from '../../src/content/rows.js';
import { doc, paragraph, pathOf, siteFixture, type SiteFixture } from './helpers.js';

let f: SiteFixture;

beforeEach(async () => {
  f = await siteFixture();
});
afterEach(() => f.close());

function formToken(page: string): string {
  const m = /name="form_token" value="([^"]+)"/.exec(page);
  if (!m?.[1]) throw new Error('no form token');
  return m[1];
}

function cookieOf(res: request.Response): string {
  const raw = res.headers['set-cookie'] as unknown as string[] | undefined;
  return (raw ?? []).map((c) => c.split(';')[0]).join('; ');
}

describe('password-protected posts', () => {
  it('shows the form instead of the body, and nothing of the body in lists, meta or search', async () => {
    const saved = await f.save({ title: 'Locked', password: 'open sesame', excerpt: 'Secret excerpt', doc: doc(paragraph('Hidden harbour words.')) });
    const page = await request(f.app).get(pathOf(saved));
    expect(page.status).toBe(200);
    expect(page.text).toContain('<form class="password-form" method="post"');
    expect(page.text).toContain('This content is protected');
    expect(page.text).not.toContain('Hidden harbour words.');
    expect(page.text).not.toContain('Secret excerpt');
    const home = await request(f.app).get('/');
    expect(home.text).toContain('Locked');
    expect(home.text).not.toContain('Secret excerpt');
    const search = await request(f.app).get('/?s=hidden');
    expect(search.text).not.toContain('Locked');
  });

  it('unlocks with the right password for this post only, and locks again after a new password', async () => {
    const saved = await f.save({ title: 'Locked', password: 'open sesame', doc: doc(paragraph('Hidden harbour words.')) });
    const other = await f.save({ title: 'Also locked', password: 'open sesame', doc: doc(paragraph('Other words.')) });
    const path = pathOf(saved);
    const page = await request(f.app).get(path);

    const wrong = await request(f.app).post(path).type('form').send({ form_token: formToken(page.text), post_password: 'nope' });
    expect(wrong.status).toBe(303);
    expect(wrong.headers['location']).toBe(`${path}?pp=wrong`);
    expect(wrong.headers['cache-control']).toBe('no-store');
    const notice = await request(f.app).get(`${path}?pp=wrong`);
    expect(notice.text).toContain('role="alert"');

    const right = await request(f.app).post(path).type('form').send({ form_token: formToken(page.text), post_password: 'open sesame' });
    expect(right.status).toBe(303);
    expect(right.headers['location']).toBe(path);
    const setCookie = String(right.headers['set-cookie']);
    expect(setCookie).toContain(`folio_pp_${saved.post.id}=`);
    expect(setCookie).toContain('HttpOnly');
    expect(setCookie).toContain('SameSite=Lax');
    const cookie = cookieOf(right);

    const open = await request(f.app).get(path).set('Cookie', cookie);
    expect(open.text).toContain('Hidden harbour words.');
    expect(open.headers['cache-control']).toBe('private, no-store');
    const stillLocked = await request(f.app).get(pathOf(other)).set('Cookie', cookie);
    expect(stillLocked.text).not.toContain('Other words.');

    await f.save({ id: saved.post.id, title: 'Locked', password: 'a new one' } as never);
    const relocked = await request(f.app).get(path).set('Cookie', cookie);
    expect(relocked.text).not.toContain('Hidden harbour words.');
  });

  it('refuses a missing or forged form token', async () => {
    const saved = await f.save({ title: 'Locked', password: 'open sesame' });
    const res = await request(f.app).post(pathOf(saved)).type('form').send({ form_token: '1.abc', post_password: 'open sesame' });
    expect(res.status).toBe(303);
    expect(res.headers['location']).toBe(`${pathOf(saved)}?pp=expired`);
    expect(res.headers['set-cookie']).toBeUndefined();
  });

  it('limits attempts per address and post', async () => {
    const saved = await f.save({ title: 'Locked', password: 'open sesame' });
    const path = pathOf(saved);
    const token = formToken((await request(f.app).get(path)).text);
    const statuses: number[] = [];
    for (let i = 0; i < 12; i++) {
      statuses.push((await request(f.app).post(path).type('form').send({ form_token: token, post_password: `guess ${i}` })).status);
    }
    expect(statuses.slice(0, 10).every((s) => s === 303)).toBe(true);
    expect(statuses.slice(10)).toEqual([429, 429]);
  });

  it('a forged cookie does not unlock', async () => {
    const saved = await f.save({ title: 'Locked', password: 'open sesame', doc: doc(paragraph('Hidden harbour words.')) });
    const forged = `folio_pp_${saved.post.id}=${Date.now() + 1000}.AAAA`;
    const res = await request(f.app).get(pathOf(saved)).set('Cookie', forged);
    expect(res.text).not.toContain('Hidden harbour words.');
  });
});

describe('preview', () => {
  it('renders the unsaved state of a draft, noindex and private', async () => {
    const saved = await f.save({ title: 'Draft title', status: 'draft', doc: doc(paragraph('Saved words.')) });
    const row = getPostRow(f.site.db, saved.post.id);
    if (!row) throw new Error('no row');
    const { url } = await createPreviewToken(row, f.admin, {
      title: 'Unsaved <title>',
      excerpt: '',
      doc: doc(paragraph('Unsaved words.')),
      meta: {},
      layout: 'default',
    });
    const res = await request(f.app).get(url);
    expect(res.status).toBe(200);
    expect(res.text).toContain('Unsaved &lt;title&gt;');
    expect(res.text).toContain('Unsaved words.');
    expect(res.text).not.toContain('Saved words.');
    expect(res.text).toContain('<meta name="robots" content="noindex">');
    expect(res.headers['cache-control']).toBe('private, no-store');
    expect(res.headers['content-security-policy']).toBeDefined();
    // The token is a bearer secret: the page's own requests must not carry it in Referer.
    expect(res.headers['referrer-policy']).toBe('no-referrer');
    const unknown = await request(f.app).get(`/preview/${'A'.repeat(43)}`);
    expect(unknown.headers['referrer-policy']).toBe('no-referrer');
  });

  it('stops working when the post is trashed or its creator may no longer edit it', async () => {
    const author = await f.user('author');
    const saved = await f.save({ title: 'Their draft', status: 'draft' }, author);
    const row = getPostRow(f.site.db, saved.post.id);
    if (!row) throw new Error('no row');
    const { url } = await createPreviewToken(row, author, { title: 'Unsaved', excerpt: '', doc: doc(paragraph('Unsaved words.')), meta: {}, layout: 'default' });
    const status = async (): Promise<number> => (await request(f.app).get(url)).status;
    expect(await status()).toBe(200);

    f.site.db.prepare("UPDATE users SET role = 'subscriber' WHERE id = ?").run(author.id);
    expect(await status()).toBe(404);
    f.site.db.prepare("UPDATE users SET role = 'author' WHERE id = ?").run(author.id);
    expect(await status()).toBe(200);

    f.site.db.prepare('UPDATE users SET disabled_at = ? WHERE id = ?').run(Date.now(), author.id);
    expect(await status()).toBe(404);
    f.site.db.prepare('UPDATE users SET disabled_at = NULL WHERE id = ?').run(author.id);
    expect(await status()).toBe(200);

    f.site.db.prepare("UPDATE posts SET status = 'trash' WHERE id = ?").run(saved.post.id);
    const trashed = await request(f.app).get(url);
    expect(trashed.status).toBe(404);
    expect(trashed.text).not.toContain('Unsaved words.');
  });

  it('answers an unknown token with the 404 page', async () => {
    const res = await request(f.app).get(`/preview/${'A'.repeat(43)}`);
    expect(res.status).toBe(404);
    expect(res.text).toContain('Page not found');
  });
});
