// "Restore this revision" (PLAN 12.11): the revision replaces the editor's document and its title, excerpt and
// meta as one undo step, and the post is saved with `saveReason: 'restore'`, so the server records a revision
// with that reason. The revisions screen sends the user to the editor with the revision id in the route state;
// the editor screen calls restoreRevision once the post is open.
import type { Post } from '@folio/shared/hooks';
import type { FolioDoc } from '@folio/shared/schema';
import { api } from '../../app/api';
import type { Editor } from '../store/editor';
import { postInput, saveStore, serverStatusOf } from '../toolbar/save';

/** GET /api/v1/revisions/:id (7.4). */
export interface RevisionView {
  id: number;
  postId: number;
  title: string;
  excerpt: string;
  doc: FolioDoc;
  meta: Record<string, unknown>;
  createdAt: number;
}

/** A row of GET /api/v1/posts/:id/revisions (7.4), newest first. */
export interface RevisionItem {
  id: number;
  reason: 'save' | 'publish' | 'restore' | 'import';
  authorName: string;
  createdAt: number;
  stats: { added: number; removed: number; changed: number; moved: number };
}

/** The route state the revisions screen hands to the editor. */
export interface RestoreRequest {
  restoreRevision: number;
}

export function isRestoreRequest(state: unknown): state is RestoreRequest {
  return typeof state === 'object' && state !== null && typeof (state as { restoreRevision?: unknown }).restoreRevision === 'number';
}

export function fetchRevision(id: number, signal?: AbortSignal): Promise<RevisionView> {
  return api.get<RevisionView>(`/revisions/${id}`, signal ? { signal } : {});
}

/** Puts a revision into the editor as one undo step. */
export function applyRevision(editor: Editor, revision: Pick<RevisionView, 'title' | 'excerpt' | 'doc' | 'meta'>): void {
  editor.transaction(() => {
    editor.actions.replaceDocument(revision.doc);
    editor.actions.setFields({ title: revision.title, excerpt: revision.excerpt, meta: revision.meta });
  });
}

export type RestoreOutcome = 'restored' | 'unsaved';

/**
 * Applies the revision and saves it with reason `restore`. When the save fails, the restored content stays in
 * the editor, unsaved, so the top bar's save (and its conflict dialog) can take over.
 */
export async function restoreRevision(editor: Editor, revisionId: number): Promise<RestoreOutcome> {
  const revision = await fetchRevision(revisionId);
  const s0 = editor.doc.getState();
  if (s0.postId === null || revision.postId !== s0.postId) return 'unsaved';
  applyRevision(editor, revision);
  const s = editor.doc.getState();
  const status = serverStatusOf(editor);
  const rev = s.rev;
  editor.meta.setSaving('save');
  try {
    const result = await api.patch<{ post: Post }>(
      `/posts/${s.postId}`,
      { ...postInput(editor, status), saveReason: 'restore' },
      { headers: { 'If-Match': String(s.version) } },
    );
    editor.meta.markSaved(result.post.version, Date.now());
    if (editor.doc.getState().rev !== rev) editor.meta.setDirty(true);
    saveStore(editor).setState({ serverStatus: result.post.status });
    return 'restored';
  } catch {
    editor.meta.setSaving('idle');
    return 'unsaved';
  }
}
