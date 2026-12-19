// Autosave (PLAN 12.10): 5 s after the last change and at most 30 s into a burst, a local copy a second after a
// change, retries with backoff, the local copy removed by a save and kept by a load, and the restore choice.
import type { Block } from '@folio/shared/schema';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../../src/app/api';
import {
  AUTOSAVE_DELAY_MS,
  AUTOSAVE_MAX_WAIT_MS,
  LOCAL_COPY_MS,
  RETRY_MS,
  hasUnsavedChanges,
  startAutosave,
  type AutosaveBody,
} from '../../../src/editor/autosave/autosave';
import { localCopyKey, readLocalCopy, removeLocalCopy, writeLocalCopy, type LocalCopy } from '../../../src/editor/autosave/local-copy';
import { applyRestore, pickRestore, type LoadedPost } from '../../../src/editor/autosave/restore';
import { saveStore } from '../../../src/editor/toolbar/save';
import { bid, doc, makeEditor, para, plain } from '../store/fixtures';

const P1 = bid('p1');
const P2 = bid('p2');
const USER = 3;

/** A Storage over a Map. */
function memoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (k) => map.get(k) ?? null,
    key: (i) => [...map.keys()][i] ?? null,
    removeItem: (k) => void map.delete(k),
    setItem: (k, v) => void map.set(k, v),
  };
}

function setup(blocks: Block[] = [para(P1, 'Hello')]) {
  const h = makeEditor([]);
  h.editor.load({ doc: doc(...blocks), postId: 7, postType: 'page', lang: 'en', version: 4, fields: { title: 'About' } });
  const storage = memoryStorage();
  const sent: AutosaveBody[] = [];
  let fail: unknown = null;
  const send = vi.fn(async (_id: number, body: AutosaveBody) => {
    sent.push(body);
    if (fail !== null) throw fail;
  });
  const controller = startAutosave(h.editor, { userId: USER, storage, send, now: () => Date.now() });
  const type = (s: string) => h.editor.actions.setFields({ title: s });
  return { ...h, storage, sent, send, controller, type, failWith: (e: unknown) => (fail = e) };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(1_000_000);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('startAutosave', () => {
  it('saves to the server 5 s after the last change', async () => {
    const h = setup();
    h.type('A');
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS - 100);
    h.type('Ab');
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS - 100);
    expect(h.send).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(200);
    expect(h.send).toHaveBeenCalledTimes(1);
    expect(h.sent[0]).toMatchObject({ baseVersion: 4, title: 'Ab' });
    expect(h.sent[0]?.doc.blocks.map((b) => b.id)).toEqual([P1]);
    expect(h.s().dirty).toBe(false);
    expect(h.s().saving).toBe('idle');
    h.controller.stop();
  });

  it('saves at most 30 s into a burst of changes', async () => {
    const h = setup();
    for (let elapsed = 0; elapsed < AUTOSAVE_MAX_WAIT_MS; elapsed += 2_000) {
      h.type(`T${elapsed}`);
      await vi.advanceTimersByTimeAsync(2_000);
    }
    expect(h.send).toHaveBeenCalledTimes(1);
    h.controller.stop();
  });

  it('keeps a local copy a second after a change, and removes it when the post saves', async () => {
    const h = setup();
    h.type('Local');
    await vi.advanceTimersByTimeAsync(LOCAL_COPY_MS);
    const copy = readLocalCopy(7, USER, h.storage);
    expect(copy).toMatchObject({ version: 4, title: 'Local' });
    expect(h.storage.getItem(localCopyKey(7, USER))).not.toBeNull();
    h.editor.meta.markSaved(5, Date.now());
    expect(readLocalCopy(7, USER, h.storage)).toBeNull();
    h.controller.stop();
  });

  it('keeps the local copy when another document loads', async () => {
    const h = setup();
    h.type('Kept');
    await vi.advanceTimersByTimeAsync(LOCAL_COPY_MS);
    h.editor.load({ doc: doc(para(P2, 'Theirs')), postId: 7, postType: 'page', lang: 'en', version: 6 });
    expect(readLocalCopy(7, USER, h.storage)?.title).toBe('Kept');
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS * 2);
    expect(h.send).not.toHaveBeenCalled();
    h.controller.stop();
  });

  it('retries with backoff and reports a refused autosave', async () => {
    const h = setup();
    h.failWith(new ApiError(500, 'internal', 'Broken'));
    h.type('A');
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS);
    expect(h.send).toHaveBeenCalledTimes(1);
    expect(h.s().saving).toBe('error');
    expect(saveStore(h.editor).getState().error?.message).toBe('Broken');
    await vi.advanceTimersByTimeAsync((RETRY_MS[0] ?? 0) - 1);
    expect(h.send).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(h.send).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(RETRY_MS[1] ?? 0);
    expect(h.send).toHaveBeenCalledTimes(3);
    h.failWith(null);
    await vi.advanceTimersByTimeAsync(RETRY_MS[2] ?? 0);
    expect(h.send).toHaveBeenCalledTimes(4);
    expect(h.s().saving).toBe('idle');
    expect(saveStore(h.editor).getState().error).toBeNull();
    h.controller.stop();
  });

  it('stays dirty when the document changed while the autosave was on its way', async () => {
    const h = setup();
    let release: () => void = () => undefined;
    h.send.mockImplementationOnce(() => new Promise<void>((resolve) => (release = resolve)));
    h.type('First');
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS);
    h.type('Second');
    release();
    await vi.advanceTimersByTimeAsync(0);
    expect(h.s().dirty).toBe(true);
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS);
    expect(h.send).toHaveBeenCalledTimes(2);
    expect(h.s().dirty).toBe(false);
    h.controller.stop();
  });

  it('waits while a manual save is on its way', async () => {
    const h = setup();
    h.type('A');
    saveStore(h.editor).setState({ phase: 'saving' });
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS);
    expect(h.send).not.toHaveBeenCalled();
    saveStore(h.editor).setState({ phase: 'idle' });
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS);
    expect(h.send).toHaveBeenCalledTimes(1);
    h.controller.stop();
  });

  it('flushes at once on request', async () => {
    const h = setup();
    h.type('Now');
    await h.controller.flush();
    expect(h.send).toHaveBeenCalledTimes(1);
    h.controller.stop();
  });
});

describe('hasUnsavedChanges', () => {
  it('counts dirty documents and saves on their way', () => {
    expect(hasUnsavedChanges({ dirty: true, saving: 'idle' })).toBe(true);
    expect(hasUnsavedChanges({ dirty: false, saving: 'save' })).toBe(true);
    expect(hasUnsavedChanges({ dirty: false, saving: 'idle' })).toBe(false);
    expect(hasUnsavedChanges({ dirty: false, saving: 'error' })).toBe(false);
  });
});

describe('local copy', () => {
  it('writes, reads and removes one copy per post and user', () => {
    const storage = memoryStorage();
    const copy: LocalCopy = { version: 2, savedAt: 5, title: 'T', excerpt: '', doc: doc(para(P1, 'x')), meta: {} };
    expect(writeLocalCopy(7, USER, copy, storage)).toBe(true);
    expect(readLocalCopy(7, USER, storage)).toEqual(copy);
    expect(readLocalCopy(7, USER + 1, storage)).toBeNull();
    removeLocalCopy(7, USER, storage);
    expect(readLocalCopy(7, USER, storage)).toBeNull();
  });

  it('ignores a copy that is not one', () => {
    const storage = memoryStorage();
    storage.setItem(localCopyKey(7, USER), '{"title": 3}');
    expect(readLocalCopy(7, USER, storage)).toBeNull();
    storage.setItem(localCopyKey(7, USER), 'not json');
    expect(readLocalCopy(7, USER, storage)).toBeNull();
  });

  it('works without storage', () => {
    expect(readLocalCopy(7, USER, null)).toBeNull();
    expect(writeLocalCopy(7, USER, { version: 1, savedAt: 1, title: '', doc: doc(), meta: {} }, null)).toBe(false);
  });
});

describe('pickRestore', () => {
  const loaded: LoadedPost = { id: 7, version: 4, updatedAt: 1_000, title: 'About', excerpt: '', doc: doc(para(P1, 'Saved')), meta: {} };
  const local = (over: Partial<LocalCopy> = {}): LocalCopy => ({
    version: 4,
    savedAt: 3_000,
    title: 'About',
    excerpt: '',
    doc: doc(para(P1, 'Local')),
    meta: {},
    ...over,
  });
  const server = { baseVersion: 4, title: 'About', excerpt: '', doc: doc(para(P1, 'Server')), meta: {}, updatedAt: 2_000 };

  it('offers a local copy newer than every server save', () => {
    expect(pickRestore(loaded, server, local())).toMatchObject({ source: 'local', savedAt: 3_000 });
  });

  it('offers a local copy whose content differs from the post, whatever the times', () => {
    // Older than the server autosave.
    expect(pickRestore(loaded, server, local({ savedAt: 1_500 }))).toMatchObject({ source: 'local', savedAt: 1_500 });
    // Older than the post: the copy Load theirs keeps, made before the other person's save.
    expect(pickRestore(loaded, null, local({ savedAt: 900 }))).toMatchObject({ source: 'local', savedAt: 900, doc: doc(para(P1, 'Local')) });
    expect(pickRestore(loaded, { ...server, updatedAt: 500 }, local({ savedAt: 900 }))).toMatchObject({ source: 'local' });
    // Only the title differs.
    expect(pickRestore(loaded, null, local({ savedAt: 900, doc: loaded.doc, title: 'About us' }))).toMatchObject({ source: 'local' });
  });

  it('never offers a local copy that holds the post as loaded, whatever the times', () => {
    expect(pickRestore(loaded, null, local({ doc: loaded.doc }))).toBeNull();
    expect(pickRestore(loaded, null, local({ savedAt: 900, doc: loaded.doc }))).toBeNull();
    // An older copy without an excerpt keeps the post's excerpt, so it is the same content.
    expect(pickRestore(loaded, null, local({ doc: loaded.doc, excerpt: undefined }))).toBeNull();
  });

  it('offers the server autosave when there is no local copy or the copy holds the post', () => {
    expect(pickRestore(loaded, server, null)).toMatchObject({ source: 'server', savedAt: 2_000 });
    expect(pickRestore(loaded, server, local({ doc: loaded.doc }))).toMatchObject({ source: 'server', savedAt: 2_000 });
  });

  it('offers no server autosave older than the post or the same as the post', () => {
    expect(pickRestore(loaded, { ...server, updatedAt: 500 }, null)).toBeNull();
    expect(pickRestore(loaded, { ...server, doc: loaded.doc }, local({ doc: loaded.doc }))).toBeNull();
    expect(pickRestore(loaded, null, null)).toBeNull();
  });
});

describe('applyRestore', () => {
  it('restores the kept changes as one undo step', () => {
    const h = makeEditor([]);
    h.editor.load({ doc: doc(para(P1, 'Saved')), postId: 7, postType: 'page', lang: 'en', version: 4, fields: { title: 'About' } });
    applyRestore(h.editor, { source: 'local', savedAt: 3_000, version: 4, title: 'About us', excerpt: 'Short', doc: doc(para(P2, 'Kept')), meta: {} });
    expect(h.s().children['root']).toEqual([P2]);
    expect(plain(h.s().byId[P2]?.attrs['text'])).toBe('Kept');
    expect(h.s().fields.title).toBe('About us');
    expect(h.s().fields.excerpt).toBe('Short');
    expect(h.s().dirty).toBe(true);
    h.editor.undo();
    expect(h.s().children['root']).toEqual([P1]);
    expect(h.s().fields.title).toBe('About');
  });
});
