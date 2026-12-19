// The `comments` template variable (PLAN 8.4, 13.7, 3.5): the approved comments of a post as a tree, the form and
// the notice after a post. W7 builds it in P2. Until then there are no comments and no form to post one, so the
// phase 0 stub answers an empty, closed view and the P1 site renderer can call it on every singular page.
import type { Request } from 'express';
import type { CommentsView, Post } from '@folio/shared/hooks';
import { EMPTY } from '@folio/shared/render';

export function commentsView(_post: Post, _req: Request): CommentsView {
  return { list: [], count: 0, open: false, form: EMPTY, notice: null };
}
