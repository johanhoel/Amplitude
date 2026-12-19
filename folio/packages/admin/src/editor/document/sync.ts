// Keeps the document panel's facts in step with the server (PLAN 12.9): after a save the post's link, slug,
// author and password state may have changed, so the post is read again (view context, without the document's
// autosave) and the panel's info is updated from it.
import type { Post } from '@folio/shared/hooks';
import { useEffect } from 'react';
import { api } from '../../app/api';
import type { Editor } from '../store/editor';
import { infoFromPost, setDocumentInfo } from './info';

/** Watches the post's version: a new version without a new load is a save, and the info is read again. */
export function watchSaves(editor: Editor, fetchPost: (id: number) => Promise<Post> = (id) => api.get<Post>(`/posts/${id}`)): () => void {
  let seq = 0;
  return editor.doc.subscribe((s, prev) => {
    if (s.postId === null || s.postId !== prev.postId || s.version === prev.version) return;
    // editor.load() starts again from rev 0; a save keeps the document's rev.
    if (s.rev === 0 && prev.rev !== 0) return;
    const mine = ++seq;
    fetchPost(s.postId)
      .then((post) => {
        if (mine !== seq) return;
        setDocumentInfo(editor, infoFromPost(post));
        // A password typed here is now stored: the field goes back to "keep the stored one".
        const fields = editor.doc.getState().fields;
        if (typeof fields.password === 'string' && fields.password !== '' && post.hasPassword) {
          editor.doc.setState({ fields: { ...fields, password: null } });
        }
      })
      .catch(() => undefined);
  });
}

export function useDocumentSync(editor: Editor): void {
  useEffect(() => watchSaves(editor), [editor]);
}
