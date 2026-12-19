// Save draft, Publish, Update and Preview of the top bar (PLAN 12.10, 12.11). A save is PATCH /api/v1/posts/:id
// with If-Match and the whole PostInput (7.3); a 409 keeps the conflict for the dialog, a 422 outlines the failing
// blocks (4.9, 12.8). The document's save fields (version, dirty, saving, server errors) change through
// editor.meta, outside the history.
import type { Post, PostInput } from '@folio/shared/hooks';
import type { PostStatus } from '@folio/shared/schema';
import { useStore } from 'zustand';
import { createStore, type StoreApi } from 'zustand/vanilla';
import { api, isApiError, type ApiError } from '../../app/api';
import { infoFromPost, setDocumentInfo } from '../document/info';
import type { DocFields, ServerError } from '../store/doc-store';
import { useEditor } from '../store/context';
import type { Editor } from '../store/editor';

/** What a 409 `conflict` tells about the newer version (12.10). */
export interface ConflictInfo {
  version: number;
  updatedAt: number | null;
  /** "Saved by Anna 14:02", already in the admin language. */
  message: string;
  /** The status the refused save asked for, so Overwrite repeats it. */
  status: PostStatus;
}

export interface SaveState {
  /** 'conflict' and 'invalid' wait for the user (the dialog, the error list). */
  phase: 'idle' | 'saving' | 'error' | 'conflict' | 'invalid';
  /** The last failure of any other kind (network, 403, 5xx). */
  error: ApiError | null;
  conflict: ConflictInfo | null;
  /** The post's status on the server: the button says Publish until it is published. Null until known. */
  serverStatus: PostStatus | null;
  /** The pre-publish panel ("Ready to publish?") is open. */
  publishOpen: boolean;
}

const stores = new WeakMap<Editor, StoreApi<SaveState>>();

export function saveStore(editor: Editor): StoreApi<SaveState> {
  let store = stores.get(editor);
  if (store === undefined) {
    store = createStore<SaveState>()(() => ({
      phase: 'idle',
      error: null,
      conflict: null,
      serverStatus: null,
      publishOpen: false,
    }));
    stores.set(editor, store);
  }
  return store;
}

export function useSaveState<T>(selector: (s: SaveState) => T): T {
  return useStore(saveStore(useEditor()), selector);
}

/** The post's status on the server: the one the last save returned, else the one the document was loaded with. */
export function serverStatusOf(editor: Editor): PostStatus {
  return saveStore(editor).getState().serverStatus ?? editor.doc.getState().fields.status;
}

/** Statuses the top bar calls published: Update saves them as they are. */
export const LIVE_STATUSES: readonly PostStatus[] = ['published', 'scheduled', 'private'];

export function isLive(status: PostStatus): boolean {
  return LIVE_STATUSES.includes(status);
}

/** The publish capability of the post type (6.2): pages use the *_pages set, everything else *_posts. */
export function publishCapability(postType: string): string {
  return postType === 'page' ? 'publish_pages' : 'publish_posts';
}

/** The status a Publish asks for: scheduled when the date is in the future, pending without publish rights. */
export function publishStatus(editor: Editor, now = Date.now()): PostStatus {
  const s = editor.doc.getState();
  if (!editor.can(publishCapability(s.postType))) return 'pending';
  if (s.fields.status === 'private') return 'private';
  const at = s.fields.publishedAt;
  return at !== null && at > now ? 'scheduled' : 'published';
}

/**
 * The status Update saves for a live post: the document panel's when it is live too (a published post made
 * private, or public again), else the one on the server.
 */
export function updateStatus(editor: Editor): PostStatus {
  const status = editor.doc.getState().fields.status;
  return isLive(status) ? status : serverStatusOf(editor);
}

/** The status Save draft keeps: pending stays pending, everything not live becomes a draft. */
export function draftStatus(editor: Editor): PostStatus {
  const current = serverStatusOf(editor);
  return current === 'pending' ? 'pending' : 'draft';
}

/**
 * The PostInput of a save: every field the editor holds, the document, and the status. Fields that would change
 * something by accident are left out: an empty slug (the server makes one), an unknown author (0), the layout
 * when none is chosen, and the password unless the document panel set one ('' removes the protection).
 */
export function postInput(editor: Editor, status: PostStatus): PostInput {
  const s = editor.doc.getState();
  const f = s.fields;
  const input: PostInput = {
    title: f.title,
    status,
    publishedAt: f.publishedAt,
    excerpt: f.excerpt,
    doc: editor.toDoc(),
    parentId: f.parentId,
    menuOrder: f.menuOrder,
    featuredMediaId: f.featuredMediaId,
    commentStatus: f.commentStatus,
    sticky: f.sticky,
    terms: f.terms,
    meta: f.meta,
  };
  if (f.slug !== '') input.slug = f.slug;
  if (f.authorId > 0) input.authorId = f.authorId;
  if (f.layout !== '') input.layout = f.layout;
  if (typeof f.password === 'string') input.password = f.password === '' ? null : f.password;
  return input;
}

interface ConflictDetail {
  version?: unknown;
  updatedAt?: unknown;
  message?: unknown;
}

function conflictOf(error: ApiError, status: PostStatus): ConflictInfo {
  const detail = (error.details.find((d) => d.path === 'version') ?? error.details[0] ?? {}) as ConflictDetail;
  return {
    version: typeof detail.version === 'number' ? detail.version : 0,
    updatedAt: typeof detail.updatedAt === 'number' ? detail.updatedAt : null,
    message: typeof detail.message === 'string' && detail.message !== '' ? detail.message : error.message,
    status,
  };
}

/** The 422 details as server errors; the ones with a blockId outline that block (12.8). */
export function serverErrorsOf(error: ApiError): ServerError[] {
  const list = error.details.length > 0 ? error.details : [{ path: '', message: error.message }];
  return list.map((d) => {
    const out: ServerError = {
      path: typeof d.path === 'string' ? d.path : '',
      code: typeof d['code'] === 'string' ? d['code'] : error.code,
      message: d.message,
    };
    if (typeof d.blockId === 'string' && d.blockId !== '') out.blockId = d.blockId;
    return out;
  });
}

export type SaveOutcome = 'saved' | 'conflict' | 'invalid' | 'error' | 'busy' | 'unsaved';

/**
 * The fields the server decides (status, slug, publish date), written back after a save unless the user changed
 * them while it ran. `before` holds the fields as they were when the request went out.
 */
function syncFields(editor: Editor, before: DocFields, post: Post): void {
  const f = editor.doc.getState().fields;
  const next = { ...f };
  if (f.status === before.status) next.status = post.status;
  if (f.slug === before.slug) next.slug = post.slug;
  if (f.publishedAt === before.publishedAt) next.publishedAt = post.publishedAt;
  const changed = next.status !== f.status || next.slug !== f.slug || next.publishedAt !== f.publishedAt;
  // A server answer, not an edit: it goes in without a history step, as the save fields of docMeta do.
  if (changed) editor.doc.setState({ fields: next });
}

/**
 * Saves the post with a status. `version` overrides If-Match (Overwrite after a conflict). The document stays
 * dirty when it changed while the request ran.
 */
export async function savePost(editor: Editor, status: PostStatus, opts: { version?: number } = {}): Promise<SaveOutcome> {
  const store = saveStore(editor);
  const s0 = editor.doc.getState();
  if (s0.postId === null) return 'unsaved';
  if (store.getState().phase === 'saving') return 'busy';
  const input = postInput(editor, status);
  const rev = s0.rev;
  store.setState({ phase: 'saving', error: null, conflict: null });
  editor.meta.setSaving('save');
  try {
    const result = await api.patch<{ post: Post; revisionId: number | null; warnings?: unknown[] }>(`/posts/${s0.postId}`, input, {
      headers: { 'If-Match': String(opts.version ?? s0.version) },
    });
    const post = result.post;
    editor.meta.markSaved(post.version, Date.now());
    if (editor.doc.getState().rev !== rev) editor.meta.setDirty(true);
    syncFields(editor, s0.fields, post);
    store.setState({ phase: 'idle', serverStatus: post.status, publishOpen: false });
    return 'saved';
  } catch (error) {
    if (!isApiError(error)) {
      editor.meta.setSaving('error');
      store.setState({ phase: 'error', error: null });
      throw error;
    }
    if (error.code === 'conflict' || error.status === 409) {
      editor.meta.setSaving('idle');
      store.setState({ phase: 'conflict', conflict: conflictOf(error, status) });
      return 'conflict';
    }
    if (error.status === 422) {
      const errors = serverErrorsOf(error);
      editor.meta.setServerErrors(errors);
      editor.meta.setSaving('idle');
      store.setState({ phase: 'invalid', publishOpen: false });
      const first = errors.find((e) => e.blockId !== undefined && editor.doc.getState().byId[e.blockId] !== undefined);
      if (first?.blockId !== undefined) editor.ui.getState().selectBlocks([first.blockId], { focus: true });
      return 'invalid';
    }
    editor.meta.setSaving('error');
    store.setState({ phase: 'error', error });
    return 'error';
  }
}

/** Repeats the refused save over the newer version (Overwrite in the conflict dialog). */
export function overwrite(editor: Editor): Promise<SaveOutcome> {
  const conflict = saveStore(editor).getState().conflict;
  if (conflict === null) return Promise.resolve('unsaved');
  return savePost(editor, conflict.status, { version: conflict.version });
}

const keepers = new WeakMap<Editor, Set<() => void>>();

/**
 * Runs `keep` just before Load theirs replaces the document, so the autosave module can keep this user's version
 * as the local copy (12.10). The returned function stops it.
 */
export function beforeLoadTheirs(editor: Editor, keep: () => void): () => void {
  let set = keepers.get(editor);
  if (set === undefined) {
    set = new Set();
    keepers.set(editor, set);
  }
  set.add(keep);
  return () => {
    keepers.get(editor)?.delete(keep);
  };
}

/** The saved version of the post, as Load theirs and the conflict dialog's comparison show it. */
export function fetchTheirs(postId: number, signal?: AbortSignal): Promise<Post> {
  return api.get<Post>(`/posts/${postId}`, { query: { context: 'edit' }, ...(signal !== undefined ? { signal } : {}) });
}

/**
 * Loads the other person's version (Load theirs). This user's version is kept first as the local copy (12.10),
 * which stays until their next successful save, so it can be restored.
 */
export async function loadTheirs(editor: Editor): Promise<boolean> {
  const postId = editor.doc.getState().postId;
  if (postId === null) return false;
  const post = await fetchTheirs(postId);
  for (const keep of keepers.get(editor) ?? []) keep();
  const s = editor.doc.getState();
  editor.load({
    postId: post.id,
    postType: post.type,
    mode: s.mode,
    lang: post.lang,
    version: post.version,
    doc: post.doc,
    savedAt: post.updatedAt,
    fields: {
      title: post.title,
      slug: post.slug,
      status: post.status,
      publishedAt: post.publishedAt,
      excerpt: post.excerpt,
      authorId: post.authorId ?? 0,
      parentId: post.parentId,
      menuOrder: post.menuOrder,
      featuredMediaId: post.featuredMediaId,
      layout: post.layout,
      commentStatus: post.commentStatus,
      sticky: post.sticky,
      terms: post.terms,
      meta: post.meta,
    },
  });
  // The link, the saved slug and the password state are theirs too; watchSaves skips a load, so set them here.
  setDocumentInfo(editor, infoFromPost(post));
  saveStore(editor).setState({ phase: 'idle', conflict: null, serverStatus: post.status });
  return true;
}

export function dismissConflict(editor: Editor): void {
  saveStore(editor).setState({ phase: 'idle', conflict: null });
}

/** The window name previews reuse (12.11). */
export function previewWindowName(postId: number): string {
  return `folio-preview-${postId}`;
}

/**
 * Opens the preview of the unsaved state: POST /posts/:id/preview gives a one-hour URL, shown in a named window
 * that later previews reuse. The window opens before the request, so popup blockers see the click.
 */
export async function openPreview(editor: Editor): Promise<string | null> {
  const s = editor.doc.getState();
  if (s.postId === null) return null;
  const name = previewWindowName(s.postId);
  const win = typeof window.open === 'function' ? window.open('', name) : null;
  try {
    const { url } = await api.post<{ url: string; expiresAt: number }>(`/posts/${s.postId}/preview`, {
      title: s.fields.title,
      excerpt: s.fields.excerpt,
      doc: editor.toDoc(),
      meta: s.fields.meta,
      // A post always has a layout on the server; 'default' stands in until the document panel has loaded it.
      layout: s.fields.layout === '' ? 'default' : s.fields.layout,
    });
    if (win !== null && !win.closed) win.location.href = url;
    else window.open(url, name);
    return url;
  } catch (error) {
    win?.close();
    throw error;
  }
}
