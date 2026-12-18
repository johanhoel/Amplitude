// The save pipeline steps of PLAN 4.9 seen through the API: the 422 shape with paths and block ids, migrations,
// nesting, meta, revisions (12.11), autosave and the 409 of a stale save (12.10), and slug clashes (11.5).
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Post } from '@folio/shared/hooks';
import { blockStats } from '../../src/content/revisions.js';
import { registerMetaField, unregisterMetaFields } from '../../src/content/meta.js';
import { setOption } from '../../src/db/options.js';
import {
  blockId,
  contentSite,
  del,
  docOf,
  get,
  heading,
  makePost,
  paragraph,
  patch,
  put,
  type ContentSite,
} from './helpers.js';

let cs: ContentSite;

beforeEach(async () => {
  cs = await contentSite();
});
afterEach(() => {
  unregisterMetaFields('test');
  cs.site.close();
});

describe('422 details', () => {
  it('names the block and the path of a bad attribute, nested or not', async () => {
    const p = await makePost(cs.admin, { title: 'Shape' });
    const bad = heading('Too deep', 7);
    const res = await patch(cs.admin, p.id, p.version, { doc: docOf(paragraph('ok'), bad) });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('validation_failed');
    expect(res.body.error.details).toEqual([{ path: 'doc.blocks[1].attrs.level', message: 'Must be 6 or less.', blockId: bad.id }]);

    const inner = heading('Nested', 0);
    const columns = {
      id: blockId(),
      type: 'core/columns',
      attrs: {},
      inner: [
        { id: blockId(), type: 'core/column', attrs: {}, inner: [paragraph('left')] },
        { id: blockId(), type: 'core/column', attrs: {}, inner: [inner] },
      ],
    };
    const nested = await patch(cs.admin, p.id, p.version, { doc: docOf(columns) });
    expect(nested.status).toBe(422);
    expect(nested.body.error.details[0]).toMatchObject({ path: 'doc.blocks[0].inner[1].inner[0].attrs.level', blockId: inner.id });
  });

  it('reports structure problems, unknown attributes and nesting', async () => {
    const p = await makePost(cs.admin, { title: 'Structure' });
    const noId = await patch(cs.admin, p.id, p.version, { doc: { v: 1, blocks: [{ id: 'nope', type: 'core/paragraph', attrs: {} }] } });
    expect(noId.status).toBe(422);
    expect(noId.body.error.details[0].path).toBe('doc.blocks[0].id');

    const extra = paragraph('x');
    extra.attrs['onclick'] = 'alert(1)';
    const unknown = await patch(cs.admin, p.id, p.version, { doc: docOf(extra) });
    expect(unknown.status).toBe(422);
    expect(unknown.body.error.details[0]).toMatchObject({ path: 'doc.blocks[0].attrs', blockId: extra.id });

    const orphan = { id: blockId(), type: 'core/column', attrs: {}, inner: [] };
    const nesting = await patch(cs.admin, p.id, p.version, { doc: docOf(orphan) });
    expect(nesting.status).toBe(422);
    expect(nesting.body.error.details[0]).toMatchObject({ path: 'doc.blocks[0]', blockId: orphan.id });

    const notDoc = await patch(cs.admin, p.id, p.version, { doc: 'text' });
    expect(notDoc.status).toBe(422);
    expect(notDoc.body.error.details[0].path).toBe('doc');
  });

  it('migrates old block versions and reports a failing migration on its block', async () => {
    const p = await makePost(cs.admin, { title: 'Old blocks' });
    const old = { id: blockId(), type: 'core/heading', v: 1, attrs: { text: [{ type: 'text', text: 'Old' }], size: 3 } };
    const res = await patch(cs.admin, p.id, p.version, { doc: docOf(old) });
    expect(res.status).toBe(200);
    expect(res.body.post.doc.blocks[0]).toMatchObject({ v: 2, attrs: { level: 3 } });

    const broken = { id: blockId(), type: 'core/heading', v: 1, attrs: { size: 'broken' } };
    const fail = await patch(cs.admin, p.id, res.body.post.version, { doc: docOf(paragraph('fine'), broken) });
    expect(fail.status).toBe(422);
    expect(fail.body.error.details[0]).toMatchObject({ path: 'doc.blocks[1]', blockId: broken.id });
  });

  it('keeps unknown block types as they are', async () => {
    const p = await makePost(cs.admin, { title: 'Plugin gone' });
    const block = { id: blockId(), type: 'forms/contact', attrs: { to: 'office', fields: [1, 2] } };
    const res = await patch(cs.admin, p.id, p.version, { doc: docOf(block) });
    expect(res.status).toBe(200);
    expect(res.body.post.doc.blocks[0]).toEqual(block);
  });

  it('checks meta against registered fields', async () => {
    registerMetaField('post', 'seo.title', { type: 'text', label: '=SEO title', maxLength: 10 }, 'test');
    const p = await makePost(cs.admin, { title: 'Meta' });
    const ok = await patch(cs.admin, p.id, p.version, { meta: { 'seo.title': 'Short' } });
    expect(ok.status).toBe(200);
    expect(ok.body.post.meta).toEqual({ 'seo.title': 'Short' });
    const long = await patch(cs.admin, p.id, ok.body.post.version, { meta: { 'seo.title': 'Far too long a title' } });
    expect(long.status).toBe(422);
    expect(long.body.error.details[0].path).toBe('meta.seo.title');
    const unknown = await patch(cs.admin, p.id, ok.body.post.version, { meta: { 'other.thing': 1 } });
    expect(unknown.status).toBe(422);
    expect(unknown.body.error.details[0]).toMatchObject({ path: 'meta.other.thing', message: 'No plugin has registered this field.' });
  });
});

describe('revisions', () => {
  it('records a revision per change, none for a save without changes, and lists stats', async () => {
    const a = paragraph('One');
    const b = paragraph('Two');
    const p = await makePost(cs.admin, { title: 'Revised', doc: docOf(a, b) });
    const same = await patch(cs.admin, p.id, p.version, { title: 'Revised' });
    expect(same.status).toBe(200);
    let list = (await get(cs.admin, `/api/v1/posts/${p.id}/revisions`)).body as Array<{ id: number; reason: string; authorName: string; stats: unknown }>;
    expect(list).toHaveLength(1);
    expect(same.body.revisionId).toBe(list[0]?.id);

    const changed = { ...a, attrs: { text: [{ type: 'text', text: 'One, edited' }] } };
    const c = paragraph('Three');
    const next = await patch(cs.admin, p.id, same.body.post.version, { doc: docOf(b, changed, c) });
    list = (await get(cs.admin, `/api/v1/posts/${p.id}/revisions`)).body;
    expect(list).toHaveLength(2);
    expect(list[0]).toMatchObject({ id: next.body.revisionId, reason: 'save', authorName: 'Demo Admin' });
    expect(list[0]?.stats).toEqual({ added: 1, removed: 0, changed: 1, moved: 1 });
    expect(list[1]?.stats).toEqual({ added: 2, removed: 0, changed: 0, moved: 0 });

    const first = (await get(cs.admin, `/api/v1/revisions/${list[1]?.id}`)).body;
    expect(first).toMatchObject({ postId: p.id, title: 'Revised', doc: { blocks: [{ id: a.id }, { id: b.id }] } });
  });

  it('restores a revision as a save with the reason restore', async () => {
    const p = await makePost(cs.admin, { title: 'First title', doc: docOf(paragraph('First')) });
    const second = await patch(cs.admin, p.id, p.version, { title: 'Second title', doc: docOf(paragraph('Second')) });
    const list = (await get(cs.admin, `/api/v1/posts/${p.id}/revisions`)).body as Array<{ id: number }>;
    const old = (await get(cs.admin, `/api/v1/revisions/${list[1]?.id}`)).body as { title: string; doc: unknown };
    const restored = await patch(cs.admin, p.id, second.body.post.version, { title: old.title, doc: old.doc, saveReason: 'restore' });
    expect(restored.status).toBe(200);
    expect(restored.body.post.title).toBe('First title');
    const after = (await get(cs.admin, `/api/v1/posts/${p.id}/revisions`)).body as Array<{ reason: string }>;
    expect(after[0]?.reason).toBe('restore');
  });

  it('keeps at most revisions_keep revisions', async () => {
    setOption(cs.site.db, 'revisions_keep', 2);
    let p = await makePost(cs.admin, { title: 'v1' });
    for (const title of ['v2', 'v3', 'v4']) p = ((await patch(cs.admin, p.id, p.version, { title })).body as { post: Post }).post;
    const list = (await get(cs.admin, `/api/v1/posts/${p.id}/revisions`)).body as unknown[];
    expect(list).toHaveLength(2);
  });

  it('hides revisions from people who may not edit the post', async () => {
    const p = await makePost(cs.admin, { title: 'Private notes', doc: docOf(paragraph('x')) });
    const list = (await get(cs.admin, `/api/v1/posts/${p.id}/revisions`)).body as Array<{ id: number }>;
    const author = await cs.as('author');
    expect((await get(author, `/api/v1/posts/${p.id}/revisions`)).status).toBe(404);
    expect((await get(author, `/api/v1/revisions/${list[0]?.id}`)).status).toBe(404);
    expect((await get(cs.admin, '/api/v1/revisions/999999')).status).toBe(404);
  });

  it('counts added, removed, changed and moved blocks', () => {
    const a = paragraph('a');
    const b = paragraph('b');
    const c = paragraph('c');
    expect(blockStats(docOf(a, b, c), docOf(c, a, b))).toEqual({ added: 0, removed: 0, changed: 0, moved: 1 });
    expect(blockStats(docOf(a, b), docOf(a))).toEqual({ added: 0, removed: 1, changed: 0, moved: 0 });
    const col = { id: blockId(), type: 'core/column', attrs: {}, inner: [b] };
    expect(blockStats(docOf(a, b), docOf(a, col))).toEqual({ added: 1, removed: 0, changed: 0, moved: 1 });
  });
});

describe('autosave and conflicts', () => {
  it('stores one autosave per user, shows it in edit context, and drops it on save', async () => {
    const p = await makePost(cs.admin, { title: 'Draft', doc: docOf(paragraph('saved')) });
    const body = { baseVersion: p.version, title: 'Draft, typing', excerpt: '', doc: docOf(paragraph('typing')), meta: {} };
    expect((await put(cs.admin, `/api/v1/posts/${p.id}/autosave`, body)).status).toBe(204);
    const edit = (await get(cs.admin, `/api/v1/posts/${p.id}?context=edit`)).body as Post & { autosave: { baseVersion: number; title: string } | null; lock: null };
    expect(edit.autosave).toMatchObject({ baseVersion: p.version, title: 'Draft, typing' });
    expect(edit.lock).toBeNull();
    expect(edit.title).toBe('Draft');

    const editor = await cs.as('editor');
    expect((await get(editor, `/api/v1/posts/${p.id}?context=edit`)).body.autosave).toBeNull();
    expect((await put(editor, `/api/v1/posts/${p.id}/autosave`, { ...body, title: 'Editor typing' })).status).toBe(204);
    const rows = cs.site.db.prepare('SELECT COUNT(*) AS n FROM autosaves WHERE post_id = ?').get(p.id) as { n: number };
    expect(rows.n).toBe(2);

    await patch(cs.admin, p.id, p.version, { title: 'Saved' });
    expect((await get(cs.admin, `/api/v1/posts/${p.id}?context=edit`)).body.autosave).toBeNull();
    expect((await get(editor, `/api/v1/posts/${p.id}?context=edit`)).body.autosave).toMatchObject({ title: 'Editor typing' });
    expect((await del(editor, `/api/v1/posts/${p.id}/autosave`)).status).toBe(204);
    expect((await get(editor, `/api/v1/posts/${p.id}?context=edit`)).body.autosave).toBeNull();
  });

  it('checks the autosave body and its document shape', async () => {
    const p = await makePost(cs.admin, { title: 'Checked' });
    expect((await put(cs.admin, `/api/v1/posts/${p.id}/autosave`, { title: 'x' })).status).toBe(422);
    const res = await put(cs.admin, `/api/v1/posts/${p.id}/autosave`, { baseVersion: 1, title: '', excerpt: '', doc: { v: 1, blocks: [{}] }, meta: {} });
    expect(res.status).toBe(422);
  });

  it('answers 409 with the current version, time and user when the version is stale', async () => {
    const p = await makePost(cs.admin, { title: 'Shared' });
    const editor = await cs.as('editor');
    const first = await patch(editor, p.id, p.version, { title: 'Editor was here' });
    expect(first.status).toBe(200);
    const stale = await patch(cs.admin, p.id, p.version, { title: 'Admin too' });
    expect(stale.status).toBe(409);
    expect(stale.body.error).toMatchObject({ code: 'conflict', status: 409 });
    expect(stale.body.error.requestId).toMatch(/^r_/);
    expect(stale.body.error.details).toEqual([
      {
        path: 'version',
        message: 'The editor saved this post after you opened it.',
        version: first.body.post.version,
        updatedAt: first.body.post.updatedAt,
        updatedBy: { id: cs.users.editor.id, name: 'The editor' },
      },
    ]);
    const unchanged = (await get(cs.admin, `/api/v1/posts/${p.id}`)).body as Post;
    expect(unchanged.title).toBe('Editor was here');
  });
});

describe('slugs', () => {
  it('adds -2 and -3 for clashes of one type and language', async () => {
    const a = await makePost(cs.admin, { title: 'Spring', status: 'published' });
    const b = await makePost(cs.admin, { title: 'Spring', status: 'published' });
    const c = await makePost(cs.admin, { title: 'Spring', status: 'published', slug: 'spring' });
    expect([a.slug, b.slug, c.slug]).toEqual(['spring', 'spring-2', 'spring-3']);
    const page = await makePost(cs.admin, { title: 'Spring', status: 'published' }, 'page');
    expect(page.slug).toBe('spring');
  });

  it('shares one namespace between posts and top-level pages with /%postname%/', async () => {
    setOption(cs.site.db, 'permalink_structure', '/%postname%/');
    const page = await makePost(cs.admin, { title: 'Contact', status: 'published' }, 'page');
    const article = await makePost(cs.admin, { title: 'Contact', status: 'published' });
    expect([page.slug, article.slug]).toEqual(['contact', 'contact-2']);
    const reserved = await makePost(cs.admin, { title: 'Feed', status: 'published' });
    expect(reserved.slug).toBe('feed-2');
  });

  it('keeps reserved words off top-level pages and allows them below a parent', async () => {
    const top = await makePost(cs.admin, { title: 'Admin', status: 'published' }, 'page');
    expect(top.slug).toBe('admin-2');
    const child = await makePost(cs.admin, { title: 'Admin', status: 'published', parentId: top.id }, 'page');
    expect(child.slug).toBe('admin');
  });

  it('cleans typed slugs and falls back to the id without a title', async () => {
    const typed = await makePost(cs.admin, { title: 'X', slug: '  Crème Brûlée & Co!  ', status: 'published' });
    expect(typed.slug).toBe('creme-brulee-co');
    const untitled = await makePost(cs.admin, { status: 'published' });
    expect(untitled.slug).toBe(String(untitled.id));
  });

  it('holds a typed slug from the draft on, as the unique index of 5.1 does, but not from the trash', async () => {
    const draft = await makePost(cs.admin, { title: 'Draft only', slug: 'shared' });
    const live = await makePost(cs.admin, { title: 'Live', slug: 'shared', status: 'published' });
    expect([draft.slug, live.slug]).toEqual(['shared', 'shared-2']);
    await del(cs.admin, `/api/v1/posts/${draft.id}`);
    const after = await makePost(cs.admin, { title: 'After', slug: 'shared', status: 'published' });
    expect(after.slug).toBe('shared');
  });
});
