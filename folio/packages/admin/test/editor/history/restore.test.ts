// Restoring a revision (PLAN 12.11): the revision goes into the editor as one undo step and saves with the reason
// 'restore' and the version in If-Match. A refused save leaves the restored content in the editor, unsaved.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isRestoreRequest, restoreRevision } from '../../../src/editor/history/restore';
import { saveStore } from '../../../src/editor/toolbar/save';
import { bid, doc, makeEditor, para, plain } from '../store/fixtures';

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

const revision = { id: 31, postId: 7, title: 'Old title', excerpt: 'Old excerpt', doc: doc(para(P2, 'Old text')), meta: {}, createdAt: 1_000 };

function setup() {
  const h = makeEditor([]);
  h.editor.load({ doc: doc(para(P1, 'Now')), postId: 7, postType: 'page', lang: 'en', version: 9, fields: { title: 'New title', status: 'published' } });
  saveStore(h.editor).setState({ serverStatus: 'published' });
  return h;
}

describe('restoreRevision', () => {
  it('applies the revision and saves it with the reason restore', async () => {
    const h = setup();
    fetchMock.mockResolvedValueOnce(json(200, revision));
    fetchMock.mockResolvedValueOnce(json(200, { post: { id: 7, version: 10, status: 'published' }, revisionId: 32 }));
    await expect(restoreRevision(h.editor, 31)).resolves.toBe('restored');

    const [url, init] = fetchMock.mock.calls[1] ?? [];
    expect(String(url)).toContain('/api/v1/posts/7');
    expect(init?.method).toBe('PATCH');
    expect(new Headers(init?.headers).get('If-Match')).toBe('9');
    const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
    expect(body).toMatchObject({ saveReason: 'restore', title: 'Old title', excerpt: 'Old excerpt', status: 'published' });

    expect(h.s().version).toBe(10);
    expect(h.s().dirty).toBe(false);
    expect(plain(h.s().byId[P2]?.attrs['text'])).toBe('Old text');
    h.editor.undo();
    expect(h.s().children['root']).toEqual([P1]);
    expect(h.s().fields.title).toBe('New title');
  });

  it('leaves the restored content unsaved when the save is refused', async () => {
    const h = setup();
    fetchMock.mockResolvedValueOnce(json(200, revision));
    fetchMock.mockResolvedValueOnce(json(409, { error: { code: 'conflict', message: 'Saved by someone else', status: 409, details: [] } }));
    await expect(restoreRevision(h.editor, 31)).resolves.toBe('unsaved');
    expect(h.s().dirty).toBe(true);
    expect(h.s().saving).toBe('idle');
    expect(h.s().fields.title).toBe('Old title');
  });

  it('refuses a revision of another post', async () => {
    const h = setup();
    fetchMock.mockResolvedValueOnce(json(200, { ...revision, postId: 8 }));
    await expect(restoreRevision(h.editor, 31)).resolves.toBe('unsaved');
    expect(h.s().fields.title).toBe('New title');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('isRestoreRequest', () => {
  it('reads the route state the revisions screen sends', () => {
    expect(isRestoreRequest({ restoreRevision: 4 })).toBe(true);
    expect(isRestoreRequest({ restoreRevision: '4' })).toBe(false);
    expect(isRestoreRequest(null)).toBe(false);
  });
});
