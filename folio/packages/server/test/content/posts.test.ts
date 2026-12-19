// The posts API of PLAN 7.4 with the save pipeline of 4.9: create, update, publish, schedule, trash and restore,
// delete, duplicate, list and counts, page order and old paths, post types, slugs/check and the editor context.
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Post, PostSummary } from '@folio/shared/hooks';
import { ValidationError } from '@folio/plugin-api';
import { addAction, addFilter } from '../../src/runtime/hooks.js';
import { publishScheduled } from '../../src/content/scheduler.js';
import { runSavePipeline } from '../../src/content/save.js';
import { allPostTypes } from '../../src/content/post-types.js';
import { setOption } from '../../src/db/options.js';
import { contentSite, del, docOf, get, heading, makePost, paragraph, patch, post, put, type ContentSite } from './helpers.js';

let cs: ContentSite;

beforeEach(async () => {
  cs = await contentSite();
});
afterEach(() => cs.site.close());

describe('POST /api/v1/posts', () => {
  it('creates an auto-draft without a slug or revision', async () => {
    const res = await post(cs.admin, '/api/v1/posts', { type: 'post', title: 'First steps' });
    expect(res.status).toBe(201);
    const p = res.body as Post;
    expect(p).toMatchObject({ type: 'post', status: 'auto-draft', lang: 'en', title: 'First steps', slug: '', version: 1 });
    expect(p.authorId).toBe(cs.adminUser.id);
    expect(p.link).toBe(`http://127.0.0.1/?p=${p.id}`);
    const revisions = await get(cs.admin, `/api/v1/posts/${p.id}/revisions`);
    expect(revisions.body).toEqual([]);
  });

  it('refuses unknown types, unknown fields and unknown languages', async () => {
    expect((await post(cs.admin, '/api/v1/posts', { type: 'recipe' })).status).toBe(422);
    expect((await post(cs.admin, '/api/v1/posts', { type: 'post', status: 'published' })).status).toBe(422);
    const lang = await post(cs.admin, '/api/v1/posts', { type: 'post', lang: 'xx' });
    expect(lang.status).toBe(422);
    expect(lang.body.error.details[0]).toMatchObject({ path: 'lang' });
  });

  it('answers 501 for page templates until P3', async () => {
    const res = await post(cs.admin, '/api/v1/posts', { type: 'page', templateId: 'about' });
    expect(res.status).toBe(501);
  });
});

describe('PATCH /api/v1/posts/:id', () => {
  it('saves a draft, then publishes it with a slug, a date and a revision', async () => {
    const draft = await makePost(cs.admin, { title: 'Harbor notes', doc: docOf(paragraph('Boats at rest.')) });
    expect(draft.status).toBe('draft');
    expect(draft.slug).toBe('');
    expect(draft.publishedAt).toBeNull();

    const res = await patch(cs.admin, draft.id, draft.version, { status: 'published' });
    expect(res.status).toBe(200);
    const { post: published, revisionId, warnings } = res.body as { post: Post; revisionId: number; warnings: unknown[] };
    expect(published.status).toBe('published');
    expect(published.slug).toBe('harbor-notes');
    expect(published.publishedAt).toBeGreaterThan(0);
    expect(published.version).toBe(draft.version + 1);
    expect(warnings).toEqual([]);
    const d = new Date(published.publishedAt as number);
    const month = String(d.getUTCMonth() + 1).padStart(2, '0');
    expect(published.link).toBe(`http://127.0.0.1/${d.getUTCFullYear()}/${month}/harbor-notes/`);
    const revisions = (await get(cs.admin, `/api/v1/posts/${draft.id}/revisions`)).body as Array<{ id: number; reason: string }>;
    expect(revisions[0]).toMatchObject({ id: revisionId, reason: 'publish' });

    const row = cs.site.db.prepare('SELECT content_text, content_hash FROM posts WHERE id = ?').get(draft.id) as {
      content_text: string;
      content_hash: string;
    };
    expect(row.content_text).toBe('Boats at rest.');
    expect(row.content_hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('cleans titles and excerpts and keeps the If-Match forms', async () => {
    const p = await makePost(cs.admin, { title: '  Two\nlines\t ', excerpt: 'One\r\ntwo\u0007' });
    expect(p.title).toBe('Two lines');
    expect(p.excerpt).toBe('One\ntwo');
    const weak = await cs.admin.agent
      .patch(`/api/v1/posts/${p.id}`)
      .set('X-Folio-CSRF', cs.admin.csrf)
      .set('If-Match', `W/"${p.version}"`)
      .send({ title: 'Weak' });
    expect(weak.status).toBe(200);
    const bare = await cs.admin.agent
      .patch(`/api/v1/posts/${p.id}`)
      .set('X-Folio-CSRF', cs.admin.csrf)
      .set('If-Match', String(p.version + 1))
      .send({ title: 'Bare' });
    expect(bare.status).toBe(200);
  });

  it('needs If-Match', async () => {
    const p = await makePost(cs.admin, { title: 'No version' });
    const res = await patch(cs.admin, p.id, null, { title: 'Changed' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('bad_request');
    expect(res.body.error.details[0]).toMatchObject({ path: 'If-Match' });
  });

  it('refuses trash and auto-draft as a status, and a type or language change', async () => {
    const p = await makePost(cs.admin, { title: 'Steady' });
    expect((await patch(cs.admin, p.id, p.version, { status: 'trash' })).status).toBe(422);
    expect((await patch(cs.admin, p.id, p.version, { status: 'auto-draft' })).status).toBe(422);
    expect((await patch(cs.admin, p.id, p.version, { type: 'page' })).status).toBe(422);
    expect((await patch(cs.admin, p.id, p.version, { lang: 'sv' })).status).toBe(422);
  });

  it('fires post.saved, post.status_changed, post.published and content.changed', async () => {
    const seen: string[] = [];
    addAction('post.saved', ({ isNew, post: saved }) => void seen.push(`saved:${isNew}:${saved.status}`));
    addAction('post.status_changed', ({ from, to }) => void seen.push(`status:${from}>${to}`));
    addAction('post.published', () => void seen.push('published'));
    addAction('content.changed', ({ kind }) => void seen.push(`changed:${kind}`));
    const p = await makePost(cs.admin, { title: 'Events' });
    seen.length = 0;
    await patch(cs.admin, p.id, p.version, { status: 'published' });
    expect(seen).toEqual(['saved:false:published', 'status:draft>published', 'published', 'changed:post']);
  });

  it('fires post.published once, for the first publish, and keeps a back-dated publish date', async () => {
    const fired: number[] = [];
    addAction('post.published', ({ post: done }) => void fired.push(done.id));
    const backdate = Date.now() - 86_400_000;
    const p = await makePost(cs.admin, { title: 'Once', publishedAt: backdate });
    const pub = await patch(cs.admin, p.id, p.version, { status: 'published' });
    expect(pub.body.post.publishedAt).toBe(backdate);
    const back = await patch(cs.admin, p.id, pub.body.post.version, { status: 'draft' });
    await patch(cs.admin, p.id, back.body.post.version, { status: 'published' });
    expect(fired).toEqual([p.id]);
  });

  it('lets post.before_save change the input and refuse it with a ValidationError', async () => {
    addFilter('post.before_save', (input) => ({ ...input, title: `${input.title ?? ''} (checked)` }));
    const p = await makePost(cs.admin, { title: 'Filtered' });
    expect(p.title).toBe('Filtered (checked)');
    addFilter('post.before_save', (input) => {
      if (input.title?.includes('forbidden')) throw new ValidationError('=Titles may not say that.', 'title');
      return input;
    });
    const res = await patch(cs.admin, p.id, p.version, { title: 'A forbidden word' });
    expect(res.status).toBe(422);
    expect(res.body.error.details[0]).toEqual({ path: 'title', message: 'Titles may not say that.' });
  });

  it('checks parent, featured image, terms and layout', async () => {
    const parent = await makePost(cs.admin, { title: 'Parent', status: 'published' }, 'page');
    const child = await makePost(cs.admin, { title: 'Child', parentId: parent.id, status: 'published' }, 'page');
    expect(child.link).toBe('http://127.0.0.1/parent/child/');
    const loop = await patch(cs.admin, parent.id, parent.version, { parentId: child.id });
    expect(loop.status).toBe(422);
    expect(loop.body.error.details[0]).toMatchObject({ path: 'parentId' });

    const article = await makePost(cs.admin, { title: 'Article' });
    expect((await patch(cs.admin, article.id, article.version, { parentId: parent.id })).status).toBe(422);
    expect((await patch(cs.admin, article.id, article.version, { featuredMediaId: 999 })).body.error.details[0].path).toBe('featuredMediaId');
    expect((await patch(cs.admin, article.id, article.version, { terms: { category: [999] } })).body.error.details[0].path).toBe('terms.category[0]');
    expect((await patch(cs.admin, article.id, article.version, { terms: { genre: [1] } })).body.error.details[0].path).toBe('terms.genre');
    expect((await patch(cs.admin, article.id, article.version, { layout: 'Wide Layout' })).status).toBe(422);
  });
});

describe('scheduling', () => {
  it('schedules a future date and publishes it when the time comes', async () => {
    const p = await makePost(cs.admin, { title: 'Later' });
    const when = Date.now() + 3600_000;
    const res = await patch(cs.admin, p.id, p.version, { status: 'published', publishedAt: when });
    expect(res.body.post).toMatchObject({ status: 'scheduled', publishedAt: when, slug: 'later' });
    const published: number[] = [];
    addAction('post.published', ({ post: done }) => void published.push(done.id));
    expect(await publishScheduled(cs.site.db, Date.now())).toEqual([]);
    expect(await publishScheduled(cs.site.db, when + 1)).toEqual([p.id]);
    expect(published).toEqual([p.id]);
    const after = await get(cs.admin, `/api/v1/posts/${p.id}`);
    expect(after.body.status).toBe('published');
    expect(after.body.version).toBe(res.body.post.version + 1);
  });

  it('needs a date to schedule, and a past date publishes at once', async () => {
    const p = await makePost(cs.admin, { title: 'Dated' });
    const none = await patch(cs.admin, p.id, p.version, { status: 'scheduled' });
    expect(none.status).toBe(422);
    expect(none.body.error.details[0]).toMatchObject({ path: 'publishedAt' });
    const past = await patch(cs.admin, p.id, p.version, { status: 'scheduled', publishedAt: Date.now() - 60_000 });
    expect(past.body.post.status).toBe('published');
  });

  it('registers core.publish_scheduled and core.autosave_cleanup', () => {
    const names = (cs.site.db.prepare("SELECT name, schedule FROM tasks WHERE owner = 'core'").all() as { name: string; schedule: string }[]).map(
      (r) => `${r.name} ${r.schedule}`,
    );
    expect(names).toContain('core.publish_scheduled every:60');
    expect(names.some((n) => n.startsWith('core.autosave_cleanup daily:'))).toBe(true);
  });
});

describe('trash, restore and delete', () => {
  it('moves to the trash, frees the slug, and restores with the slug made unique', async () => {
    const first = await makePost(cs.admin, { title: 'Same name', status: 'published' });
    const events: string[] = [];
    addAction('post.trashed', () => void events.push('trashed'));
    addAction('post.restored', () => void events.push('restored'));
    expect((await del(cs.admin, `/api/v1/posts/${first.id}`)).status).toBe(204);
    const trashed = (await get(cs.admin, `/api/v1/posts/${first.id}?context=edit`)).body as Post;
    expect(trashed.status).toBe('trash');
    const row = cs.site.db.prepare('SELECT trash_prev_status, trashed_at FROM posts WHERE id = ?').get(first.id) as {
      trash_prev_status: string;
      trashed_at: number;
    };
    expect(row.trash_prev_status).toBe('published');
    expect(row.trashed_at).toBeGreaterThan(0);

    const second = await makePost(cs.admin, { title: 'Same name', status: 'published' });
    expect(second.slug).toBe('same-name');
    expect((await patch(cs.admin, first.id, trashed.version, { title: 'x' })).status).toBe(422);

    const restored = await post(cs.admin, `/api/v1/posts/${first.id}/restore`);
    expect(restored.status).toBe(200);
    expect(restored.body).toMatchObject({ status: 'published', slug: 'same-name-2' });
    expect(events).toEqual(['trashed', 'restored']);
  });

  it('a second DELETE without force leaves a trashed post alone; force deletes it and its rows', async () => {
    const p = await makePost(cs.admin, { title: 'Gone soon', status: 'published', doc: docOf(paragraph('Text')) });
    await del(cs.admin, `/api/v1/posts/${p.id}`);
    expect((await del(cs.admin, `/api/v1/posts/${p.id}`)).status).toBe(204);
    expect((await get(cs.admin, `/api/v1/posts/${p.id}?context=edit`)).body.status).toBe('trash');
    let deleted: { by: unknown } | null = null;
    addAction('post.deleted', (payload) => {
      deleted = payload;
    });
    expect((await del(cs.admin, `/api/v1/posts/${p.id}?force=1`)).status).toBe(204);
    expect((await get(cs.admin, `/api/v1/posts/${p.id}?context=edit`)).status).toBe(404);
    expect(deleted).toMatchObject({ by: { login: 'demo' } });
    const left = cs.site.db.prepare('SELECT COUNT(*) AS n FROM revisions WHERE post_id = ?').get(p.id) as { n: number };
    expect(left.n).toBe(0);
  });
});

describe('GET /api/v1/posts', () => {
  it('lists published posts to visitors and every status to editors, with counts', async () => {
    await makePost(cs.admin, { title: 'Out', status: 'published' });
    await makePost(cs.admin, { title: 'Draft one' });
    const theirs = await cs.as('author');
    await makePost(theirs, { title: 'Author draft' });
    const anon = await request(cs.site.app).get('/api/v1/posts');
    expect(anon.status).toBe(200);
    expect(anon.body.items.map((p: PostSummary) => p.title)).toEqual(['Out']);
    const draftsAnon = await request(cs.site.app).get('/api/v1/posts?status=draft');
    expect(draftsAnon.status).toBe(401);

    const all = await get(cs.admin, '/api/v1/posts?counts=1&orderBy=title&order=asc');
    expect(all.body.items.map((p: PostSummary) => p.title)).toEqual(['Author draft', 'Draft one', 'Out']);
    expect(all.body.counts).toMatchObject({ all: 3, mine: 2, published: 1, draft: 2, trash: 0 });
    expect(all.body).toMatchObject({ total: 3, page: 1, perPage: 20 });

    const drafts = await get(cs.admin, '/api/v1/posts?status=draft&author=' + cs.users.author.id);
    expect(drafts.body.items.map((p: PostSummary) => p.title)).toEqual(['Author draft']);
    const searched = await get(cs.admin, '/api/v1/posts?search=draft');
    expect(searched.body.total).toBe(2);
  });

  it('counts per type and language what each user may see', async () => {
    cs.site.db.prepare("INSERT INTO languages (code, locale, name, url_prefix, public, position) VALUES ('sv', 'sv-SE', 'Svenska', 'sv', 1, 1)").run();
    const author = await cs.as('author');
    const inSwedish = async (title: string, status: string): Promise<void> => {
      const created = await post(cs.admin, '/api/v1/posts', { type: 'post', lang: 'sv' });
      expect(created.status).toBe(201);
      expect((await patch(cs.admin, created.body.id, created.body.version, { title, status })).status).toBe(200);
    };
    await makePost(cs.admin, { title: 'Open', status: 'published' });
    await makePost(cs.admin, { title: 'Draft' });
    await makePost(cs.admin, { title: 'Hidden', status: 'private' });
    const gone = await makePost(cs.admin, { title: 'Gone', status: 'published' });
    expect((await del(cs.admin, `/api/v1/posts/${gone.id}`)).status).toBe(204);
    await makePost(author, { title: 'Author draft' });
    await makePost(author, { title: 'Author post', status: 'published' });
    await makePost(author, { title: 'Author private', status: 'private' });
    await inSwedish('Öppen', 'published');
    await inSwedish('Utkast', 'draft');
    await makePost(cs.admin, { title: 'About', status: 'published' }, 'page');
    await makePost(cs.admin, { title: 'Page draft' }, 'page');

    const counts = async (a: Awaited<ReturnType<typeof cs.as>>, query: string) => (await get(a, `/api/v1/posts?counts=1${query}`)).body.counts;
    const none = { 'auto-draft': 0, pending: 0, scheduled: 0 };
    expect(await counts(cs.admin, '')).toEqual({ ...none, all: 8, mine: 5, published: 3, draft: 3, private: 2, trash: 1 });
    expect(await counts(cs.admin, '&lang=en')).toEqual({ ...none, all: 6, mine: 3, published: 2, draft: 2, private: 2, trash: 1 });
    expect(await counts(cs.admin, '&lang=sv')).toEqual({ ...none, all: 2, mine: 2, published: 1, draft: 1, private: 0, trash: 0 });
    expect(await counts(cs.admin, '&type=page')).toEqual({ ...none, all: 2, mine: 2, published: 1, draft: 1, private: 0, trash: 0 });
    // An author sees the drafts of others but only their own private posts (read_private_posts, 6.3), and of the
    // pages only the published ones (no edit_pages).
    expect(await counts(author, '&lang=en')).toEqual({ ...none, all: 5, mine: 3, published: 2, draft: 2, private: 1, trash: 1 });
    expect(await counts(author, '&type=page')).toEqual({ ...none, all: 1, mine: 0, published: 1, draft: 0, private: 0, trash: 0 });
    // A subscriber may list published posts only.
    expect(await counts(await cs.as('subscriber'), '')).toEqual({ ...none, all: 3, mine: 0, published: 3, draft: 0, private: 0, trash: 0 });
    // A visitor gets the list without counts.
    const anon = await request(cs.site.app).get('/api/v1/posts?counts=1');
    expect(anon.status).toBe(200);
    expect(anon.body.counts).toBeUndefined();
  });

  it('finds a protected post by its excerpt only for users who may edit it', async () => {
    const locked = await makePost(cs.admin, { title: 'Members', status: 'published', password: 'open sesame', excerpt: 'zebracode summary' });
    const open = await makePost(cs.admin, { title: 'Open', status: 'published', excerpt: 'quokkacode summary' });
    const author = await cs.as('author');
    const own = await makePost(author, { title: 'Mine', status: 'published', password: 'hush now', excerpt: 'zebracode notes' });
    const ids = (res: request.Response) => (res.body.items as PostSummary[]).map((p) => p.id).sort((a, b) => a - b);

    for (const q of ['zebracode', 'zebra']) {
      const anon = await request(cs.site.app).get(`/api/v1/posts?type=post&search=${q}`);
      expect(anon.status).toBe(200);
      expect(anon.body).toMatchObject({ items: [], total: 0 });
    }
    expect(ids(await request(cs.site.app).get('/api/v1/posts?search=quokkacode'))).toEqual([open.id]);
    // As on the site (13.8), readers do not find a protected post by search at all; it is still listed.
    expect(ids(await request(cs.site.app).get('/api/v1/posts?search=members'))).toEqual([]);
    expect(ids(await request(cs.site.app).get('/api/v1/posts'))).toEqual([locked.id, open.id, own.id]);

    expect(ids(await get(await cs.as('subscriber'), '/api/v1/posts?search=zebracode'))).toEqual([]);
    expect(ids(await get(await cs.as('contributor'), '/api/v1/posts?search=zebracode'))).toEqual([]);
    expect(ids(await get(author, '/api/v1/posts?search=zebracode'))).toEqual([own.id]);
    expect((await get(author, '/api/v1/posts?search=zebracode')).body.total).toBe(1);
    expect(ids(await get(await cs.as('editor'), '/api/v1/posts?search=zebracode'))).toEqual([locked.id, own.id]);
    expect(ids(await get(cs.admin, '/api/v1/posts?search=zebracode'))).toEqual([locked.id, own.id]);
  });

  it("matches the body of other people's unpublished posts only by title (read_post, 6.3)", async () => {
    const editor = await cs.as('editor');
    const contributor = await cs.as('contributor');
    const body = (text: string) => docOf(paragraph(`body text ${text} here`));
    const draft = await makePost(editor, { title: 'Editor draft', status: 'draft', doc: body('zebradraft') });
    const pending = await makePost(editor, { title: 'Editor pending', status: 'pending', doc: body('zebrapending') });
    const later = await makePost(editor, { title: 'Editor later', status: 'published', publishedAt: Date.now() + 3600_000, doc: body('zebralater') });
    const binned = await makePost(editor, { title: 'Editor binned', status: 'published', doc: body('zebrabinned') });
    expect((await del(editor, `/api/v1/posts/${binned.id}`)).status).toBe(204);
    const open = await makePost(editor, { title: 'Editor open', status: 'published', doc: body('zebrapublic') });
    const own = await makePost(contributor, { title: 'My notes', status: 'draft', doc: body('zebramine') });
    expect(later.status).toBe('scheduled');
    const search = async (a: typeof editor, q: string) => {
      const res = await get(a, `/api/v1/posts?type=post&status=draft,pending,scheduled,published,trash&search=${encodeURIComponent(q)}`);
      expect(res.status).toBe(200);
      return (res.body.items as PostSummary[]).map((p) => p.id).sort((a, b) => a - b);
    };

    for (const q of ['zebradraft', 'zebrad', 'body text zebrap', 'zebrapending', 'zebralater', 'zebrabinned', 'zebrab']) {
      expect(await search(contributor, q)).not.toContain(draft.id);
      expect(await search(contributor, q)).not.toContain(pending.id);
      expect(await search(contributor, q)).not.toContain(later.id);
      expect(await search(contributor, q)).not.toContain(binned.id);
    }
    expect(await search(contributor, 'zebrapublic')).toEqual([open.id]);
    expect(await search(contributor, 'zebramine')).toEqual([own.id]);
    // The titles are in the list anyway, so a title search still finds them.
    expect(await search(contributor, 'editor draft')).toEqual([draft.id]);
    expect(await search(contributor, 'editor')).toEqual([draft.id, pending.id, later.id, binned.id, open.id]);
    // Someone who may edit them finds them by their body.
    expect(await search(editor, 'zebrad')).toEqual([draft.id]);
    expect(await search(cs.admin, 'zebrab')).toEqual([binned.id]);
  });

  it('names the front page in the pages list, and only while a page is the front page', async () => {
    const home = await makePost(cs.admin, { title: 'Home', status: 'published' }, 'page');
    expect((await get(cs.admin, '/api/v1/posts?type=page')).body.frontPageGroup).toBeNull();
    setOption(cs.site.db, 'front_page', 'page');
    setOption(cs.site.db, 'front_page_group', home.translationGroup);
    expect((await get(cs.admin, '/api/v1/posts?type=page&counts=1')).body.frontPageGroup).toBe(home.translationGroup);
    expect((await request(cs.site.app).get('/api/v1/posts?type=page')).body.frontPageGroup).toBe(home.translationGroup);
    expect((await get(cs.admin, '/api/v1/posts?type=post')).body).not.toHaveProperty('frontPageGroup');
    setOption(cs.site.db, 'front_page', 'posts');
    expect((await get(cs.admin, '/api/v1/posts?type=page')).body.frontPageGroup).toBeNull();
  });

  it('pages and filters by month', async () => {
    for (const title of ['A', 'B', 'C']) await makePost(cs.admin, { title, status: 'published' });
    const page = await get(cs.admin, '/api/v1/posts?perPage=2&page=2&orderBy=title&order=asc');
    expect(page.body.items.map((p: PostSummary) => p.title)).toEqual(['C']);
    expect((await get(cs.admin, '/api/v1/posts?month=2001-01')).body.total).toBe(0);
    expect((await get(cs.admin, '/api/v1/posts?perPage=101')).status).toBe(422);
  });
});

describe('GET /api/v1/posts/:id', () => {
  it('hides drafts from visitors and blanks protected posts for readers', async () => {
    const draft = await makePost(cs.admin, { title: 'Hidden' });
    expect((await request(cs.site.app).get(`/api/v1/posts/${draft.id}`)).status).toBe(404);
    const locked = await makePost(cs.admin, {
      title: 'Members',
      status: 'published',
      password: 'open sesame',
      excerpt: 'Secret summary',
      doc: docOf(paragraph('Secret text')),
    });
    const anon = await request(cs.site.app).get(`/api/v1/posts/${locked.id}`);
    expect(anon.status).toBe(200);
    expect(anon.body).toMatchObject({ hasPassword: true, excerpt: '', doc: { blocks: [] }, meta: {} });
    const own = await get(cs.admin, `/api/v1/posts/${locked.id}`);
    expect(own.body.doc.blocks).toHaveLength(1);
    const row = cs.site.db.prepare('SELECT password_hash, content_text FROM posts WHERE id = ?').get(locked.id) as {
      password_hash: string;
      content_text: string;
    };
    expect(row.password_hash).not.toContain('open sesame');
    expect(row.content_text).toBe('');
  });

  it('answers 404 for ids that are not numbers', async () => {
    expect((await get(cs.admin, '/api/v1/posts/abc')).status).toBe(404);
    expect((await get(cs.admin, '/api/v1/posts/0')).status).toBe(404);
  });
});

describe('duplicate', () => {
  it('copies into a draft with new block ids and a copy title', async () => {
    const source = await makePost(cs.admin, { title: 'Original', status: 'published', doc: docOf(heading('Top'), paragraph('Body')) });
    const res = await post(cs.admin, `/api/v1/posts/${source.id}/duplicate`);
    expect(res.status).toBe(201);
    const copy = res.body as Post;
    expect(copy).toMatchObject({ status: 'draft', title: 'Original (copy)', slug: '' });
    expect(copy.translationGroup).not.toBe(source.translationGroup);
    expect(copy.doc.blocks.map((b) => b.type)).toEqual(['core/heading', 'core/paragraph']);
    for (const [i, b] of copy.doc.blocks.entries()) expect(b.id).not.toBe(source.doc.blocks[i]?.id);
  });
});

describe('PUT /api/v1/posts/order', () => {
  it('re-parents and reorders pages and keeps the old path', async () => {
    const about = await makePost(cs.admin, { title: 'About', status: 'published' }, 'page');
    const team = await makePost(cs.admin, { title: 'Team', status: 'published' }, 'page');
    const paths: string[] = [];
    addAction('post.path_changed', ({ oldPath, newPath }) => void paths.push(`${oldPath} > ${newPath}`));
    const res = await put(cs.admin, '/api/v1/posts/order', [
      { id: team.id, parentId: about.id, menuOrder: 2 },
      { id: about.id, parentId: null, menuOrder: 1 },
    ]);
    expect(res.status).toBe(204);
    expect(paths).toEqual(['/team/ > /about/team/']);
    const old = cs.site.db.prepare('SELECT post_id FROM old_paths WHERE path = ?').get('/team/') as { post_id: number };
    expect(old.post_id).toBe(team.id);
    const cycle = await put(cs.admin, '/api/v1/posts/order', [{ id: about.id, parentId: team.id, menuOrder: 1 }]);
    expect(cycle.status).toBe(422);
    const author = await cs.as('author');
    expect((await put(author, '/api/v1/posts/order', [{ id: about.id, parentId: null, menuOrder: 3 }])).status).toBe(403);
  });
});

describe('old paths', () => {
  it('records the old path of a published post whose slug changes', async () => {
    setOption(cs.site.db, 'permalink_structure', '/%postname%/');
    const p = await makePost(cs.admin, { title: 'Before', status: 'published' });
    expect(p.link).toBe('http://127.0.0.1/before/');
    const res = await patch(cs.admin, p.id, p.version, { slug: 'after' });
    expect(res.body.post.link).toBe('http://127.0.0.1/after/');
    const row = cs.site.db.prepare('SELECT post_id FROM old_paths WHERE path = ?').get('/before/') as { post_id: number } | undefined;
    expect(row?.post_id).toBe(p.id);
  });
});

describe('post types and helpers', () => {
  it('lists post and page with translated labels', async () => {
    const res = await get(cs.admin, '/api/v1/post-types');
    expect(res.status).toBe(200);
    expect(res.body.map((t: { name: string }) => t.name)).toEqual(['post', 'page']);
    expect(res.body[1]).toMatchObject({ labels: { singular: 'Page', plural: 'Pages', addNew: 'Add page' }, hierarchical: true, capabilityType: 'page' });
    expect(allPostTypes().map((t) => t.name)).toEqual(['post', 'page']);
    const subscriber = await cs.as('subscriber');
    expect((await get(subscriber, '/api/v1/post-types')).status).toBe(403);
  });

  it('answers 501 for the routes of later phases', async () => {
    expect((await get(cs.admin, '/api/v1/taxonomies')).status).toBe(501);
    expect((await post(cs.admin, '/api/v1/posts/bulk', { ids: [1], action: 'trash' })).status).toBe(501);
    const p = await makePost(cs.admin, { title: 'Lockable' });
    expect((await post(cs.admin, `/api/v1/posts/${p.id}/lock`)).status).toBe(501);
    expect((await get(cs.admin, `/api/v1/posts/${p.id}/revisions/compare?from=current&to=current`)).status).toBe(501);
    expect((await get(cs.admin, '/api/v1/search/admin?q=ab')).status).toBe(501);
  });

  it('checks slugs', async () => {
    await makePost(cs.admin, { title: 'Taken', status: 'published' });
    const taken = await get(cs.admin, '/api/v1/slugs/check?type=post&slug=taken');
    expect(taken.body).toEqual({ available: false, suggestion: 'taken-2' });
    const free = await get(cs.admin, '/api/v1/slugs/check?type=post&slug=free');
    expect(free.body).toEqual({ available: true, suggestion: 'free' });
    const messy = await get(cs.admin, '/api/v1/slugs/check?type=post&slug=' + encodeURIComponent('Hello World'));
    expect(messy.body).toEqual({ available: false, suggestion: 'hello-world' });
    const reserved = await get(cs.admin, '/api/v1/slugs/check?type=page&slug=admin');
    expect(reserved.body).toEqual({ available: false, suggestion: 'admin-2' });
  });

  it('gives the editor context', async () => {
    const res = await get(cs.admin, '/api/v1/editor/context');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      site: { title: 'Demo Site', tagline: '', logo: null, icon: null, homeUrl: 'http://127.0.0.1/' },
      menus: {},
      socialDefaults: [],
      features: { tokens: false, blockRender: false, users: false },
    });
    expect(res.body.languages[0]).toMatchObject({ code: 'en', isDefault: true });
  });

  it('runSavePipeline saves with the 3.5 signature', async () => {
    const { post: saved, warnings } = await runSavePipeline(
      { type: 'post', lang: 'en', title: 'From a plugin', status: 'published', doc: docOf(paragraph('Hi')) },
      cs.adminUser,
    );
    expect(saved).toMatchObject({ title: 'From a plugin', status: 'published', slug: 'from-a-plugin' });
    expect(warnings).toEqual([]);
  });
});
