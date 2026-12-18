// Capabilities of the content routes (PLAN 6.2, 6.3): what each role may create, edit, publish, delete, read and
// list, checked against the stored post, never against the request body.
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Post, PostSummary } from '@folio/shared/hooks';
import { contentSite, del, docOf, get, makePost, paragraph, patch, post, put, type ContentSite } from './helpers.js';

let cs: ContentSite;

beforeEach(async () => {
  cs = await contentSite();
});
afterEach(() => cs.site.close());

describe('contributor', () => {
  it('writes drafts, submits for review instead of publishing, and cannot touch others or published posts', async () => {
    const contributor = await cs.as('contributor');
    const own = await makePost(contributor, { title: 'My first' });
    expect(own.status).toBe('draft');
    const submitted = await patch(contributor, own.id, own.version, { status: 'published' });
    expect(submitted.status).toBe(200);
    expect(submitted.body.post.status).toBe('pending');
    expect(submitted.body.post.publishedAt).toBeNull();

    const scheduled = await patch(contributor, own.id, submitted.body.post.version, { status: 'scheduled', publishedAt: Date.now() + 3600_000 });
    expect(scheduled.body.post.status).toBe('pending');

    const editor = await cs.as('editor');
    const approved = await patch(editor, own.id, scheduled.body.post.version, { status: 'published' });
    expect(approved.body.post.status).toBe('published');
    expect((await patch(contributor, own.id, approved.body.post.version, { title: 'Edited' })).status).toBe(403);
    expect((await del(contributor, `/api/v1/posts/${own.id}`)).status).toBe(403);

    const adminDraft = await makePost(cs.admin, { title: 'Admin draft' });
    expect((await patch(contributor, adminDraft.id, adminDraft.version, { title: 'Mine now' })).status).toBe(404);
    expect((await get(contributor, `/api/v1/posts/${adminDraft.id}?context=edit`)).status).toBe(404);
    expect((await post(contributor, '/api/v1/posts', { type: 'page' })).status).toBe(403);
  });

  it('cannot hand a post to another author', async () => {
    const contributor = await cs.as('contributor');
    const own = await makePost(contributor, { title: 'Mine' });
    expect((await patch(contributor, own.id, own.version, { authorId: cs.users.author.id })).status).toBe(403);
  });
});

describe('author', () => {
  it('publishes and edits own posts, but not pages or posts of other people', async () => {
    const author = await cs.as('author');
    const own = await makePost(author, { title: 'Published by author', status: 'published' });
    expect(own.status).toBe('published');
    const edited = await patch(author, own.id, own.version, { title: 'Still mine' });
    expect(edited.status).toBe(200);

    const theirs = await makePost(cs.admin, { title: 'Admin post', status: 'published' });
    expect((await patch(author, theirs.id, theirs.version, { title: 'Taken' })).status).toBe(403);
    expect((await del(author, `/api/v1/posts/${theirs.id}`)).status).toBe(403);
    expect((await post(author, `/api/v1/posts/${theirs.id}/duplicate`)).status).toBe(403);
    expect((await post(author, '/api/v1/posts', { type: 'page' })).status).toBe(403);
  });

  it('does not see private posts of other people in lists', async () => {
    await makePost(cs.admin, { title: 'Admin private', status: 'private' });
    const author = await cs.as('author');
    await makePost(author, { title: 'Author private', status: 'private' });
    const list = await get(author, '/api/v1/posts?status=private');
    expect(list.body.items.map((p: PostSummary) => p.title)).toEqual(['Author private']);
    const editor = await cs.as('editor');
    const all = await get(editor, '/api/v1/posts?status=private&orderBy=title&order=asc');
    expect(all.body.items.map((p: PostSummary) => p.title)).toEqual(['Admin private', 'Author private']);
  });

  it('cannot set a featured image that does not exist', async () => {
    const author = await cs.as('author');
    const own = await makePost(author, { title: 'Terms' });
    const res = await patch(author, own.id, own.version, { featuredMediaId: 12345 });
    expect(res.status).toBe(422);
  });
});

describe('editor', () => {
  it('edits and publishes posts of other people and pages, and changes the author', async () => {
    const author = await cs.as('author');
    const draft = await makePost(author, { title: 'Needs edit' });
    const editor = await cs.as('editor');
    const res = await patch(editor, draft.id, draft.version, { title: 'Edited', status: 'published', authorId: cs.users.contributor.id });
    expect(res.status).toBe(200);
    expect(res.body.post).toMatchObject({ status: 'published', authorId: cs.users.contributor.id });
    const page = await makePost(editor, { title: 'Editor page', status: 'published' }, 'page');
    expect(page.status).toBe('published');
    expect((await put(editor, '/api/v1/posts/order', [{ id: page.id, parentId: null, menuOrder: 4 }])).status).toBe(204);
  });

  it('cannot make a subscriber the author', async () => {
    const editor = await cs.as('editor');
    const p = await makePost(editor, { title: 'Byline' });
    const res = await patch(editor, p.id, p.version, { authorId: cs.users.subscriber.id });
    expect(res.status).toBe(422);
    expect(res.body.error.details[0].path).toBe('authorId');
  });
});

describe('subscriber and visitors', () => {
  it('reads published posts only', async () => {
    const published = await makePost(cs.admin, { title: 'Public', status: 'published', doc: docOf(paragraph('Hello')) });
    const draft = await makePost(cs.admin, { title: 'Draft' });
    const subscriber = await cs.as('subscriber');
    expect((await post(subscriber, '/api/v1/posts', { type: 'post' })).status).toBe(403);
    expect((await get(subscriber, `/api/v1/posts/${published.id}`)).status).toBe(200);
    expect((await get(subscriber, `/api/v1/posts/${draft.id}`)).status).toBe(404);
    expect((await get(subscriber, `/api/v1/posts/${published.id}?context=edit`)).status).toBe(403);
    expect((await get(subscriber, '/api/v1/posts?status=draft')).status).toBe(403);
    expect((await get(subscriber, '/api/v1/search?q=public')).status).toBe(403);
    expect((await get(subscriber, '/api/v1/slugs/check?type=post&slug=x')).status).toBe(403);
    expect((await post(subscriber, '/api/v1/sanitize', { html: '<p>x</p>' })).status).toBe(403);
    expect((await get(subscriber, '/api/v1/editor/context')).status).toBe(403);
    expect((await get(subscriber, '/api/v1/embed/resolve?url=x')).status).toBe(403);

    const anon = request(cs.site.app);
    const view = await anon.get(`/api/v1/posts/${published.id}`);
    expect(view.status).toBe(200);
    expect((view.body as Post).meta).toEqual({});
    expect((await anon.get(`/api/v1/posts/${published.id}?context=edit`)).status).toBe(401);
    expect((await anon.post('/api/v1/posts').send({ type: 'post' })).status).toBe(403);
    expect((await anon.get(`/api/v1/posts/${published.id}/revisions`)).status).toBe(401);
  });

  it('checks the stored post, not the body, for every write', async () => {
    const theirs = await makePost(cs.admin, { title: 'Admin only', status: 'published' });
    const author = await cs.as('author');
    expect((await put(author, `/api/v1/posts/${theirs.id}/autosave`, { baseVersion: 1, title: '', excerpt: '', doc: docOf(), meta: {} })).status).toBe(403);
    expect((await post(author, `/api/v1/posts/${theirs.id}/preview`, { title: '', excerpt: '', doc: docOf(), meta: {}, layout: 'default' })).status).toBe(403);
    expect((await post(author, `/api/v1/posts/${theirs.id}/restore`)).status).toBe(403);
    expect((await get(author, `/api/v1/posts/${theirs.id}/revisions`)).status).toBe(403);
  });
});
