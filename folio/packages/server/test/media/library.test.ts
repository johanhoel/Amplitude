// The media routes of P1 (PLAN 7.4, 13.6) and their capabilities (6.1, 6.3): list with its filters, get with
// usage, update, delete to the trash; contributor, author, editor and administrator.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Media } from '@folio/shared/hooks';
import { mediaInfo } from '../../src/media/serve.js';
import { addAction } from '../../src/runtime/hooks.js';
import { installSite, makeSite, signIn, type TestSite } from '../support.js';
import { addPost, makeUser, png, signInAs, upload, type Agent } from './helpers.js';

let site: TestSite;
let admin: Agent;

beforeEach(async () => {
  site = await makeSite();
  await installSite(site);
  admin = await signIn(site);
});
afterEach(() => site.close());

async function uploaded(a: Agent, name: string, fields: Record<string, string> = {}, size = 20): Promise<Media> {
  const res = await upload(a, await png(size, size), name, fields);
  if (res.status !== 201) throw new Error(`upload failed: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body as Media;
}

function onDisk(url: string): boolean {
  return existsSync(join(site.paths.uploads, url.replace(/^\/uploads\//, '')));
}

describe('GET /api/v1/media', () => {
  it('lists newest first with page, perPage and total', async () => {
    const a = await uploaded(admin, 'one.png');
    const b = await uploaded(admin, 'two.png');
    const c = await uploaded(admin, 'three.png');
    const res = await admin.agent.get('/api/v1/media?perPage=2');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ total: 3, page: 1, perPage: 2 });
    expect(res.body.items.map((m: Media) => m.id)).toEqual([c.id, b.id]);
    const page2 = await admin.agent.get('/api/v1/media?perPage=2&page=2');
    expect(page2.body.items.map((m: Media) => m.id)).toEqual([a.id]);
    const asc = await admin.agent.get('/api/v1/media?order=asc');
    expect(asc.body.items.map((m: Media) => m.id)).toEqual([a.id, b.id, c.id]);
    expect(res.body.items[0]).not.toHaveProperty('usage');
  });

  it('filters by kind, search, month, attachment and ids', async () => {
    const post = addPost(site, { authorId: 1 });
    const harbour = await uploaded(admin, 'harbour.png', { alt: 'Boats at rest' });
    const attached = await uploaded(admin, 'market.png', { attachTo: String(post) });
    const pdf = await upload(admin, Buffer.from('%PDF-1.4\n%%EOF\n'), 'menu.pdf');
    expect(pdf.status).toBe(201);
    const ids = (q: string) => admin.agent.get(`/api/v1/media?${q}`).then((r) => r.body.items.map((m: Media) => m.id));

    expect(await ids('kind=document')).toEqual([pdf.body.id]);
    expect(await ids('kind=image,document')).toHaveLength(3);
    expect(await ids('search=boats')).toEqual([harbour.id]);
    expect(await ids('search=MARKET')).toEqual([attached.id]);
    expect(await ids('search=%25')).toEqual([]);
    expect(await ids(`attachedTo=${post}`)).toEqual([attached.id]);
    expect(await ids('attachedTo=0')).toEqual([pdf.body.id, harbour.id]);
    expect(await ids(`ids=${harbour.id},${pdf.body.id}`)).toEqual([pdf.body.id, harbour.id]);
    const now = new Date();
    const month = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
    expect(await ids(`month=${month}`)).toHaveLength(3);
    expect(await ids('month=2001-01')).toEqual([]);
  });

  it('validates the query', async () => {
    for (const q of ['perPage=101', 'page=0', 'kind=spreadsheet', 'month=2026-13', 'order=up', 'owner=1', 'ids=a']) {
      const res = await admin.agent.get(`/api/v1/media?${q}`);
      expect(res.status, q).toBe(422);
      expect(res.body.error.code).toBe('validation_failed');
    }
  });
});

describe('GET /api/v1/media/:id', () => {
  it('returns Media with where it is used', async () => {
    const m = await uploaded(admin, 'sea.png');
    const inDoc = addPost(site, { authorId: 1, title: 'Shore walk' });
    const featured = addPost(site, { authorId: 1, title: 'Cover story' });
    const autoDraft = addPost(site, { authorId: 1, title: 'Not yet', status: 'auto-draft' });
    site.db.prepare('INSERT INTO media_usage (post_id, media_id) VALUES (?, ?), (?, ?)').run(inDoc, m.id, autoDraft, m.id);
    site.db.prepare('UPDATE posts SET featured_media_id = ? WHERE id = ?').run(m.id, featured);
    const res = await admin.agent.get(`/api/v1/media/${m.id}`);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id: m.id, url: m.url, focal: { x: 0.5, y: 0.5 }, edited: false, authorId: 1 });
    expect(res.body.usage).toEqual([
      { postId: inDoc, title: 'Shore walk' },
      { postId: featured, title: 'Cover story' },
    ]);
  });

  it('leaves out the titles of posts the caller may not read (6.3 read_post)', async () => {
    await makeUser('arne', 'author');
    const author = await signInAs(site, 'arne');
    const m = await uploaded(admin, 'harbour.png');
    const open = addPost(site, { authorId: 1, title: 'Harbour open day', status: 'published' });
    const hidden = addPost(site, { authorId: 1, title: 'Secret merger', status: 'private' });
    const draftPage = addPost(site, { authorId: 1, title: 'Unannounced page', type: 'page' });
    site.db.prepare('INSERT INTO media_usage (post_id, media_id) VALUES (?, ?), (?, ?), (?, ?)').run(open, m.id, hidden, m.id, draftPage, m.id);

    const theirs = await author.agent.get(`/api/v1/media/${m.id}`);
    expect(theirs.status).toBe(200);
    expect(theirs.body.usage).toEqual([
      { postId: open, title: 'Harbour open day' },
      { postId: hidden, title: '' },
      { postId: draftPage, title: '' },
    ]);
    // The administrator may read them all.
    const mine = await admin.agent.get(`/api/v1/media/${m.id}`);
    expect(mine.body.usage.map((u: { title: string }) => u.title)).toEqual(['Harbour open day', 'Secret merger', 'Unannounced page']);

    // The 409 of a delete names such a post by its id only.
    const own = await uploaded(author, 'own.png');
    site.db.prepare('INSERT INTO media_usage (post_id, media_id) VALUES (?, ?)').run(hidden, own.id);
    const refused = await author.agent.delete(`/api/v1/media/${own.id}`).set('X-Folio-CSRF', author.csrf);
    expect(refused.status).toBe(409);
    expect(refused.body.error.details).toEqual([{ path: 'usage[0]', message: `Used in #${hidden}.` }]);
  });

  it('answers 404 for unknown and malformed ids', async () => {
    expect((await admin.agent.get('/api/v1/media/999')).status).toBe(404);
    expect((await admin.agent.get('/api/v1/media/abc')).status).toBe(404);
    expect((await admin.agent.get('/api/v1/media/0')).status).toBe(404);
  });
});

describe('PATCH /api/v1/media/:id', () => {
  it('updates title, alt, caption, description and the attachment as plain text', async () => {
    const m = await uploaded(admin, 'pier.png');
    const post = addPost(site, { authorId: 1 });
    const changed: Array<string | number> = [];
    addAction('content.changed', (e) => {
      if (e.kind === 'media') changed.push(...e.ids);
    });
    const res = await admin.agent
      .patch(`/api/v1/media/${m.id}`)
      .set('X-Folio-CSRF', admin.csrf)
      .send({ title: ' The pier\u0007 ', alt: 'A pier <b>at</b> noon', caption: 'Line one\r\nLine two', description: 'Long text', attachedPostId: post });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      title: 'The pier',
      alt: 'A pier <b>at</b> noon',
      caption: 'Line one\nLine two',
      description: 'Long text',
      attachedPostId: post,
    });
    expect(changed).toEqual([m.id]);
    expect(mediaInfo(m.id)?.alt).toBe('A pier <b>at</b> noon');

    const detach = await admin.agent.patch(`/api/v1/media/${m.id}`).set('X-Folio-CSRF', admin.csrf).send({ attachedPostId: null });
    expect(detach.body.attachedPostId).toBeNull();
  });

  it('refuses unknown fields and long values, and leaves the focal point to P2', async () => {
    const m = await uploaded(admin, 'pier.png');
    const patch = (body: object) => admin.agent.patch(`/api/v1/media/${m.id}`).set('X-Folio-CSRF', admin.csrf).send(body);
    expect((await patch({ file: '../../etc/passwd' })).status).toBe(422);
    expect((await patch({ alt: 'x'.repeat(501) })).status).toBe(422);
    expect((await patch({ attachedPostId: 999999 })).status).toBe(422);
    const focal = await patch({ focal: { x: 0.2, y: 0.8 } });
    expect(focal.status).toBe(501);
    expect(focal.body.error).toMatchObject({ code: 'not_implemented' });
  });
});

describe('DELETE /api/v1/media/:id', () => {
  it('moves the files to uploads/.trash and hides the item', async () => {
    const m = await uploaded(admin, 'old.png', {}, 900);
    const thumb = m.sizes['thumbnail']?.url ?? '';
    expect(onDisk(m.url) && onDisk(thumb)).toBe(true);
    const res = await admin.agent.delete(`/api/v1/media/${m.id}`).set('X-Folio-CSRF', admin.csrf);
    expect(res.status).toBe(204);
    expect(onDisk(m.url)).toBe(false);
    expect(onDisk(thumb)).toBe(false);
    const rel = m.url.replace(/^\/uploads\//, '');
    expect(existsSync(join(site.paths.uploadsTrash, rel))).toBe(true);
    expect(existsSync(join(site.paths.uploadsTrash, thumb.replace(/^\/uploads\//, '')))).toBe(true);
    const row = site.db.prepare('SELECT file, sizes FROM media WHERE id = ?').get(m.id) as { file: string; sizes: string };
    expect(row.file).toBe(`.trash/${rel}`);
    expect(JSON.parse(row.sizes).thumbnail.file).toMatch(/^\.trash\//);

    expect((await admin.agent.get(`/api/v1/media/${m.id}`)).status).toBe(404);
    expect((await admin.agent.get('/api/v1/media')).body.total).toBe(0);
    expect(mediaInfo(m.id)).toBeUndefined();
    expect((await admin.agent.delete(`/api/v1/media/${m.id}`).set('X-Folio-CSRF', admin.csrf)).status).toBe(404);
  });

  it('answers 409 in_use for media in use unless forced', async () => {
    const m = await uploaded(admin, 'used.png');
    const post = addPost(site, { authorId: 1, title: 'Opening hours' });
    const untitled = addPost(site, { authorId: 1, title: '' });
    site.db.prepare('INSERT INTO media_usage (post_id, media_id) VALUES (?, ?), (?, ?)').run(post, m.id, untitled, m.id);
    const res = await admin.agent.delete(`/api/v1/media/${m.id}`).set('X-Folio-CSRF', admin.csrf);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('in_use');
    expect(res.body.error.details).toEqual([
      { path: 'usage[0]', message: 'Used in Opening hours.' },
      { path: 'usage[1]', message: `Used in #${untitled}.` },
    ]);
    expect(onDisk(m.url)).toBe(true);
    const forced = await admin.agent.delete(`/api/v1/media/${m.id}?force=1`).set('X-Folio-CSRF', admin.csrf);
    expect(forced.status).toBe(204);
    expect(onDisk(m.url)).toBe(false);
  });
});

describe('later phases', () => {
  it('answer 501 for image edits, bulk actions and regeneration', async () => {
    const m = await uploaded(admin, 'x.png');
    for (const path of [`/api/v1/media/${m.id}/edit`, `/api/v1/media/${m.id}/restore-original`, '/api/v1/media/bulk', '/api/v1/media/regenerate']) {
      const res = await admin.agent.post(path).set('X-Folio-CSRF', admin.csrf).send({});
      expect(res.status, path).toBe(501);
    }
  });
});

describe('capabilities (6.1, 6.3)', () => {
  let contributor: Agent;
  let author: Agent;
  let author2: Agent;
  let editor: Agent;

  beforeEach(async () => {
    await makeUser('sam', 'subscriber');
    await makeUser('cleo', 'contributor');
    await makeUser('ada', 'author');
    await makeUser('bo', 'author');
    await makeUser('eli', 'editor');
    contributor = await signInAs(site, 'cleo');
    author = await signInAs(site, 'ada');
    author2 = await signInAs(site, 'bo');
    editor = await signInAs(site, 'eli');
  });

  it('keeps visitors, subscribers and contributors out of the library (no upload_files)', async () => {
    const m = await uploaded(admin, 'a.png');
    expect((await request(site.app).get('/api/v1/media')).status).toBe(401);
    const subscriber = await signInAs(site, 'sam');
    for (const who of [subscriber, contributor]) {
      expect((await who.agent.get('/api/v1/media')).status).toBe(403);
      expect((await who.agent.get(`/api/v1/media/${m.id}`)).status).toBe(403);
      expect((await who.agent.get('/api/v1/media/999')).status).toBe(403);
      expect((await upload(who, await png(10, 10), 'b.png')).status).toBe(403);
      expect((await who.agent.patch(`/api/v1/media/${m.id}`).set('X-Folio-CSRF', who.csrf).send({ alt: 'x' })).status).toBe(403);
      expect((await who.agent.delete(`/api/v1/media/${m.id}`).set('X-Folio-CSRF', who.csrf)).status).toBe(403);
    }
    expect((site.db.prepare('SELECT COUNT(*) AS n FROM media').get() as { n: number }).n).toBe(1);
  });

  it('lets an author upload, see the library and change only their own uploads', async () => {
    const own = await uploaded(author, 'mine.png');
    expect(own.authorId).not.toBe(1);
    const others = await uploaded(author2, 'theirs.png');
    expect((await author.agent.get('/api/v1/media')).body.total).toBe(2);
    expect((await author.agent.get(`/api/v1/media/${others.id}`)).status).toBe(200);

    const patchOwn = await author.agent.patch(`/api/v1/media/${own.id}`).set('X-Folio-CSRF', author.csrf).send({ alt: 'Mine' });
    expect(patchOwn.status).toBe(200);
    const patchOthers = await author.agent.patch(`/api/v1/media/${others.id}`).set('X-Folio-CSRF', author.csrf).send({ alt: 'No' });
    expect(patchOthers.status).toBe(403);
    expect((await author.agent.delete(`/api/v1/media/${others.id}`).set('X-Folio-CSRF', author.csrf)).status).toBe(403);
    expect((await author.agent.delete(`/api/v1/media/${own.id}`).set('X-Folio-CSRF', author.csrf)).status).toBe(204);
  });

  it("lets an editor change and delete other people's uploads", async () => {
    const authors = await uploaded(author, 'by-author.png');
    const res = await editor.agent.patch(`/api/v1/media/${authors.id}`).set('X-Folio-CSRF', editor.csrf).send({ caption: 'Edited' });
    expect(res.status).toBe(200);
    expect(res.body.caption).toBe('Edited');
    expect((await editor.agent.delete(`/api/v1/media/${authors.id}`).set('X-Folio-CSRF', editor.csrf)).status).toBe(204);
  });

  it('lets an editor attach to a page, which an author may not', async () => {
    const page = addPost(site, { authorId: 1, type: 'page' });
    expect((await upload(editor, await png(10, 10), 'e.png', { attachTo: String(page) })).status).toBe(201);
    expect((await upload(author, await png(10, 10), 'a.png', { attachTo: String(page) })).status).toBe(403);
  });
});
