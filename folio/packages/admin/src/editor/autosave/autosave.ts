// Server autosave and the local copy (PLAN 12.10).
//
// - Server autosave: 5 s after the last change, and at most 30 s after the first change of a burst while changes
//   keep coming, PUT /api/v1/posts/:id/autosave. It writes the user's autosaves row, never the post, so a
//   published page does not change until Update. A success leaves the document clean ("Saved 14:02"); a failure
//   shows "Not saved" (or "Not saved: offline") and tries again after 2, 4, 8, 16, 32 and then every 60 s.
// - Local copy: every second while the document is dirty, and at once when the page is hidden; removed after a
//   successful save or autosave. Load theirs (the conflict dialog) first writes this user's version as the copy,
//   and that copy stays, not overwritten and not removed by an autosave, until their next successful save.
// - The browser's leave prompt appears while changes are not on the server.
import type { FolioDoc } from '@folio/shared/schema';
import { api, isApiError, type ApiError } from '../../app/api';
import type { DocState } from '../store/doc-store';
import type { Editor } from '../store/editor';
import { beforeLoadTheirs, saveStore } from '../toolbar/save';
import { defaultStorage, removeLocalCopy, writeLocalCopy } from './local-copy';

export const AUTOSAVE_DELAY_MS = 5_000;
export const AUTOSAVE_MAX_WAIT_MS = 30_000;
export const LOCAL_COPY_MS = 1_000;
/** Waits before the next try after failed autosaves; the last one repeats. */
export const RETRY_MS: readonly number[] = [2_000, 4_000, 8_000, 16_000, 32_000, 60_000];

/** The body of PUT /api/v1/posts/:id/autosave (7.4). */
export interface AutosaveBody {
  baseVersion: number;
  title: string;
  excerpt: string;
  doc: FolioDoc;
  meta: Record<string, unknown>;
}

export interface AutosaveOptions {
  userId: number;
  /** Default localStorage; null keeps no local copy. */
  storage?: Storage | null;
  now?: () => number;
  /** Default PUT /api/v1/posts/:id/autosave. */
  send?: (postId: number, body: AutosaveBody) => Promise<void>;
  /** False while nothing may be written (a read-only editor). Default always. */
  enabled?: () => boolean;
}

export interface AutosaveController {
  /** Runs the server autosave now when there are changes; resolves when it is done. */
  flush(): Promise<void>;
  /** Writes the local copy now when the document is dirty. */
  writeLocal(): void;
  stop(): void;
}

/** True while changes are not on the server: the leave prompt shows. */
export function hasUnsavedChanges(s: Pick<DocState, 'dirty' | 'saving'>): boolean {
  return s.dirty || s.saving === 'save' || s.saving === 'autosave';
}

function defaultSend(postId: number, body: AutosaveBody): Promise<void> {
  return api.put<void>(`/posts/${postId}/autosave`, body);
}

export function startAutosave(editor: Editor, opts: AutosaveOptions): AutosaveController {
  const storage = opts.storage === undefined ? defaultStorage() : opts.storage;
  const now = opts.now ?? Date.now;
  const send = opts.send ?? defaultSend;
  const enabled = opts.enabled ?? (() => true);
  const doc = editor.doc;

  let burstStart: number | null = null;
  let serverTimer: ReturnType<typeof setTimeout> | null = null;
  let localTimer: ReturnType<typeof setTimeout> | null = null;
  let failures = 0;
  let running: Promise<void> | null = null;
  let stopped = false;
  /** The local copy holds the version Load theirs replaced; it stays until a save. */
  let kept = false;

  const clearServer = () => {
    if (serverTimer !== null) clearTimeout(serverTimer);
    serverTimer = null;
  };
  const clearLocal = () => {
    if (localTimer !== null) clearTimeout(localTimer);
    localTimer = null;
  };

  const copyNow = (s: DocState & { postId: number }) =>
    writeLocalCopy(
      s.postId,
      opts.userId,
      { version: s.version, savedAt: now(), title: s.fields.title, excerpt: s.fields.excerpt, doc: editor.toDoc(), meta: s.fields.meta },
      storage,
    );

  const writeLocal = () => {
    clearLocal();
    const s = doc.getState();
    if (stopped || kept || !s.dirty || s.postId === null || s.mode !== 'post') return;
    copyNow({ ...s, postId: s.postId });
  };

  /** Load theirs is about to replace the document: this user's version becomes the local copy, dirty or not. */
  const keepForLoadTheirs = () => {
    clearLocal();
    const s = doc.getState();
    if (stopped || s.postId === null || s.mode !== 'post') return;
    kept = copyNow({ ...s, postId: s.postId });
  };
  const stopKeeping = beforeLoadTheirs(editor, keepForLoadTheirs);

  const scheduleLocal = () => {
    if (localTimer === null && !stopped) localTimer = setTimeout(writeLocal, LOCAL_COPY_MS);
  };

  const schedule = (delay: number) => {
    clearServer();
    if (!stopped) serverTimer = setTimeout(() => void run(), delay);
  };

  /** After a change: 5 s from now, but never later than 30 s after the burst began. */
  const scheduleAfterChange = () => {
    const t = now();
    if (burstStart === null) burstStart = t;
    schedule(Math.max(0, Math.min(AUTOSAVE_DELAY_MS, burstStart + AUTOSAVE_MAX_WAIT_MS - t)));
  };

  const fail = (error: unknown) => {
    const delay = RETRY_MS[Math.min(failures, RETRY_MS.length - 1)] ?? AUTOSAVE_DELAY_MS;
    failures += 1;
    editor.meta.setSaving('error');
    const apiError: ApiError | null = isApiError(error) && error.code !== 'network_error' ? error : null;
    const store = saveStore(editor);
    if (store.getState().phase !== 'saving') store.setState({ error: apiError });
    schedule(delay);
  };

  const run = async (): Promise<void> => {
    serverTimer = null;
    if (running !== null) return running;
    const s = doc.getState();
    if (stopped || !s.dirty || s.postId === null || s.mode !== 'post') return;
    // A manual save is on its way or the editor is read-only: try again later instead.
    if (!enabled() || s.saving === 'save' || saveStore(editor).getState().phase === 'saving') {
      schedule(AUTOSAVE_DELAY_MS);
      return;
    }
    const rev = s.rev;
    const postId = s.postId;
    const body: AutosaveBody = { baseVersion: s.version, title: s.fields.title, excerpt: s.fields.excerpt, doc: editor.toDoc(), meta: s.fields.meta };
    burstStart = null;
    editor.meta.setSaving('autosave');
    running = (async () => {
      try {
        await send(postId, body);
        failures = 0;
        if (stopped) return;
        const after = doc.getState();
        if (after.postId !== postId) return;
        const clean = after.rev === rev && after.saving === 'autosave';
        // Not markSaved: the post's version is the same, and the save errors of a refused save stay listed.
        doc.setState({ saving: after.saving === 'autosave' ? 'idle' : after.saving, savedAt: now(), ...(clean ? { dirty: false } : {}) });
        const store = saveStore(editor);
        if (store.getState().error !== null && store.getState().phase !== 'saving') store.setState({ error: null });
        if (!clean && doc.getState().dirty) scheduleAfterChange();
      } catch (error) {
        if (!stopped) fail(error);
      } finally {
        running = null;
      }
    })();
    return running;
  };

  const unsubscribe = doc.subscribe((s, prev) => {
    if (stopped) return;
    // editor.load(): a new document (open, Load theirs). Its changes start from nothing; a local copy is kept.
    if (s.rev < prev.rev || s.postId !== prev.postId) {
      clearServer();
      clearLocal();
      burstStart = null;
      failures = 0;
      return;
    }
    // A save (not an autosave): a new post version, written while the editor said "Saving".
    const savedByHand = prev.saving === 'save' && s.saving === 'idle' && s.version !== prev.version;
    if (savedByHand) kept = false;
    const saved = savedByHand || (prev.dirty && !s.dirty && s.rev === prev.rev);
    if (saved) {
      clearServer();
      clearLocal();
      burstStart = null;
      failures = 0;
      if (s.postId !== null && !kept) removeLocalCopy(s.postId, opts.userId, storage);
      return;
    }
    const changed = (s.rev !== prev.rev && s.dirty) || (s.dirty && !prev.dirty);
    if (changed) {
      scheduleLocal();
      scheduleAfterChange();
    }
  });

  return {
    flush: () => run(),
    writeLocal,
    stop() {
      stopped = true;
      stopKeeping();
      unsubscribe();
      clearServer();
      clearLocal();
    },
  };
}
