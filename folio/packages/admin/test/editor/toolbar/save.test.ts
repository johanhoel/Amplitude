// Save draft, Publish and Update (PLAN 12.10): PATCH /posts/:id with If-Match, the 409 conflict and the 422 errors.
import type { Block } from '@folio/shared/schema';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { documentInfo, setDocumentInfo } from '../../../src/editor/document/info';
import {
  draftStatus,
  loadTheirs,
  overwrite,
  postInput,
  publishStatus,
  saveStore,
  savePost,
} from '../../../src/editor/toolbar/save';
import { bid, doc, makeEditor, para } from '../store/fixtures';

const P1 = bid('p1');
const P2 = bid('p2');

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

function post(over: Record<string, unknown> = {}) {
  return { id: 7, type: 'page', status: 'draft', slug: 'about', version: 4, publishedAt: null, ...over };
}

function setup(blocks: Block[] = [para(P1, 'Hello')], can: (cap: string) => boolean = () => true) {
  const h = makeEditor([], { can });
  h.editor.load({ doc: doc(...blocks), postId: 7, postType: 'page', lang: 'en', version: 3, fields: { title: 'About' } });
  return h;
}

describe('postInput', () => {
  it('sends the document and the fields, and leaves out what would change things by accident', () => {
    const h = setup();
    const input = postInput(h.editor, 'draft');
    expect(input.title).toBe('About');
    expect(input.status).toBe('draft');
    expect(input.doc?.blocks.map((b) => b.id)).toEqual([P1]);
    expect(input).not.toHaveProperty('slug');
    expect(input).not.toHaveProperty('authorId');
    expect(input).not.toHaveProperty('layout');
    expect(input).not.toHaveProperty('password');
  });

  it('turns an empty password into null, which removes the protection', () => {
    const h = setup();
    h.editor.actions.setFields({ password: '' });
    expect(postInput(h.editor, 'draft').password).toBeNull();
  });
});

describe('statuses', () => {
  it('publishes, schedules a future date, and submits for review without the capability', () => {
    const h = setup();
    expect(publishStatus(h.editor, 1000)).toBe('published');
    h.editor.actions.setFields({ publishedAt: 5000 });
    expect(publishStatus(h.editor, 1000)).toBe('scheduled');
    const contributor = setup(undefined, (cap) => cap !== 'publish_pages');
    expect(publishStatus(contributor.editor)).toBe('pending');
    expect(draftStatus(contributor.editor)).toBe('draft');
  });
});

describe('savePost', () => {
  it('saves with If-Match and takes the new version', async () => {
    const h = setup();
    fetchMock.mockResolvedValueOnce(json(200, { post: post({ status: 'published', slug: 'about-us' }), revisionId: 1, warnings: [] }));
    await expect(savePost(h.editor, 'published')).resolves.toBe('saved');
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/v1/posts/7');
    expect(init.method).toBe('PATCH');
    expect(new Headers(init.headers).get('If-Match')).toBe('3');
    expect(h.s().version).toBe(4);
    expect(h.s().dirty).toBe(false);
    expect(h.s().fields.status).toBe('published');
    expect(h.s().fields.slug).toBe('about-us');
    // The server's answer is not an edit.
    expect(h.editor.history.counts.getState().undo).toBe(0);
  });

  it('opens the conflict on a 409 and overwrites with the newer version', async () => {
    const h = setup();
    fetchMock.mockResolvedValueOnce(
      json(409, {
        error: {
          code: 'conflict',
          message: 'Someone else saved this page.',
          status: 409,
          details: [{ path: 'version', message: 'Someone else saved this page.', version: 9, updatedAt: 1234 }],
        },
      }),
    );
    await expect(savePost(h.editor, 'draft')).resolves.toBe('conflict');
    expect(saveStore(h.editor).getState()).toMatchObject({ phase: 'conflict', conflict: { version: 9, status: 'draft' } });

    fetchMock.mockResolvedValueOnce(json(200, { post: post({ version: 10 }), revisionId: 2 }));
    await expect(overwrite(h.editor)).resolves.toBe('saved');
    const init = fetchMock.mock.calls[1]?.[1] as RequestInit;
    expect(new Headers(init.headers).get('If-Match')).toBe('9');
    expect(h.s().version).toBe(10);
    expect(saveStore(h.editor).getState().phase).toBe('idle');
  });

  it('Load theirs takes their link, saved slug and password state as well as their fields', async () => {
    const h = setup();
    setDocumentInfo(h.editor, { link: 'http://localhost/about/', savedSlug: 'about', hasPassword: false });
    fetchMock.mockResolvedValueOnce(
      json(200, {
        ...post({ version: 9, slug: 'about-us', title: 'About us' }),
        lang: 'en',
        link: 'http://localhost/about-us/',
        hasPassword: true,
        authorName: 'Erik',
        createdAt: 1000,
        updatedAt: 2000,
        doc: doc(para(P2, 'Theirs')),
        excerpt: '',
        authorId: 2,
        parentId: null,
        menuOrder: 0,
        featuredMediaId: null,
        layout: '',
        commentStatus: 'closed',
        sticky: false,
        terms: {},
        meta: {},
      }),
    );
    await expect(loadTheirs(h.editor)).resolves.toBe(true);
    expect(h.s().fields).toMatchObject({ title: 'About us', slug: 'about-us' });
    expect(documentInfo(h.editor).getState()).toMatchObject({ link: 'http://localhost/about-us/', savedSlug: 'about-us', hasPassword: true });
  });

  it('lists the 422 errors and selects the first block with one', async () => {
    const h = setup([para(P1, 'a'), para(P2, 'b')]);
    fetchMock.mockResolvedValueOnce(
      json(422, {
        error: {
          code: 'validation_failed',
          message: 'The document has errors.',
          status: 422,
          details: [{ path: 'doc.blocks.1.attrs.text', message: 'Too long', blockId: P2 }],
        },
      }),
    );
    await expect(savePost(h.editor, 'draft')).resolves.toBe('invalid');
    expect(h.s().serverErrors).toEqual([{ path: 'doc.blocks.1.attrs.text', code: 'validation_failed', message: 'Too long', blockId: P2 }]);
    expect(h.ui().selection).toMatchObject({ kind: 'blocks', ids: [P2] });
  });

  it('keeps the document dirty when it changed while the save ran', async () => {
    const h = setup();
    let answer: (r: Response) => void = () => undefined;
    fetchMock.mockReturnValueOnce(new Promise<Response>((resolve) => (answer = resolve)));
    const saving = savePost(h.editor, 'draft');
    await expect(savePost(h.editor, 'draft')).resolves.toBe('busy');
    h.editor.actions.updateAttrs(P1, { dropCap: true });
    answer(json(200, { post: post(), revisionId: 1 }));
    await expect(saving).resolves.toBe('saved');
    expect(h.s().dirty).toBe(true);
  });
});
