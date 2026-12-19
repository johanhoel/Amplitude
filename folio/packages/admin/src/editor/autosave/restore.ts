// Which unsaved changes to offer when a post opens (PLAN 12.10): a local copy whose content differs from the post
// as loaded, whatever the times (the copy Load theirs keeps is older than the autosaves of later typing), else a
// server autosave newer than the post. A copy that holds the same content as the post is never offered.
import type { FolioDoc } from '@folio/shared/schema';
import { api } from '../../app/api';
import type { ServerAutosave } from '../document/post';
import type { Editor } from '../store/editor';
import { removeLocalCopy, type LocalCopy } from './local-copy';

export interface RestoreCandidate {
  source: 'local' | 'server';
  /** When the changes were kept. */
  savedAt: number;
  /** The post version they were made on. */
  version: number;
  title: string;
  /** null: the copy has no excerpt (an older local copy), and the post's stays. */
  excerpt: string | null;
  doc: FolioDoc;
  meta: Record<string, unknown>;
}

/** The post as it was loaded, for the comparison. */
export interface LoadedPost {
  id: number;
  version: number;
  updatedAt: number;
  title: string;
  excerpt: string;
  doc: FolioDoc;
  meta: Record<string, unknown>;
}

function sameContent(post: LoadedPost, c: Pick<RestoreCandidate, 'title' | 'excerpt' | 'doc' | 'meta'>): boolean {
  return (
    post.title === c.title &&
    (c.excerpt === null || post.excerpt === c.excerpt) &&
    JSON.stringify(post.doc) === JSON.stringify(c.doc) &&
    JSON.stringify(post.meta) === JSON.stringify(c.meta)
  );
}

export function pickRestore(post: LoadedPost, autosave: ServerAutosave | null, local: LocalCopy | null): RestoreCandidate | null {
  if (local !== null) {
    const c: RestoreCandidate = {
      source: 'local',
      savedAt: local.savedAt,
      version: local.version,
      title: local.title,
      excerpt: local.excerpt ?? null,
      doc: local.doc,
      meta: local.meta,
    };
    if (!sameContent(post, c)) return c;
  }
  if (autosave !== null && autosave.updatedAt > post.updatedAt) {
    const c: RestoreCandidate = {
      source: 'server',
      savedAt: autosave.updatedAt,
      version: autosave.baseVersion,
      title: autosave.title,
      excerpt: autosave.excerpt,
      doc: autosave.doc,
      meta: autosave.meta,
    };
    if (!sameContent(post, c)) return c;
  }
  return null;
}

/** Puts the kept changes into the editor as one undo step; the document is dirty afterwards and saves as usual. */
export function applyRestore(editor: Editor, c: RestoreCandidate): void {
  editor.transaction(() => {
    editor.actions.replaceDocument(c.doc);
    editor.actions.setFields({ title: c.title, meta: c.meta, ...(c.excerpt !== null ? { excerpt: c.excerpt } : {}) });
  });
}

/** Discard: the local copy goes, and the server autosave too, so neither is offered again. */
export async function discardKept(postId: number, userId: number, hasServerAutosave: boolean, storage?: Storage | null): Promise<void> {
  removeLocalCopy(postId, userId, storage);
  if (hasServerAutosave) await api.del<void>(`/posts/${postId}/autosave`);
}
