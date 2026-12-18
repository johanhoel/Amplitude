// Post queries for the site, blocks and plugins (PLAN 3.5, 7.3): api.posts.query calls this too. W6 builds it in P1.
import type { Post, User } from '@folio/shared/hooks';
import type { PostQuery } from '@folio/shared/render';
import { notImplementedError } from '../runtime/errors.js';

/** The posts `user` may read that match `q`, and how many match in all. */
export function queryPosts(_q: PostQuery, _user: User | null): { posts: Post[]; total: number } {
  throw notImplementedError('P1', 'post queries');
}
