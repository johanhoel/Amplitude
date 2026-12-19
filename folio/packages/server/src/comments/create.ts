// Creating a comment (PLAN 13.7, 3.5): the checks, comment.before_save, the spam service, the insert,
// comment.created and the notification mails. The public form and POST /api/v1/comments both call it. W7 builds it
// in P2.
import type { CommentInput, User } from '@folio/shared/hooks';
import { notImplementedError } from '../runtime/errors.js';

export interface CommentContext {
  user: User | null;
  ip: string;
  userAgent: string;
  lang: string;
}

export async function createComment(
  _input: CommentInput,
  _ctx: CommentContext,
): Promise<{ id: number; status: 'approved' | 'pending' | 'spam' }> {
  throw notImplementedError('P2', 'comments');
}
