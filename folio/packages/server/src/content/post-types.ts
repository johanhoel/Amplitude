// The post type registry (PLAN 3.5, 6.2): core's `post` and `page`, and the types plugins register with
// api.content.registerPostType. W4 builds it in P1.
import type { PostTypeDef } from '@folio/plugin-api';
import { notImplementedError } from '../runtime/errors.js';

export type RegisteredPostType = PostTypeDef & { owner: string };

/** Registers a post type; the owner defaults to `core`. */
export function registerPostType(_def: PostTypeDef, _owner?: string): void {
  throw notImplementedError('P1', 'post types');
}

export function getPostType(_name: string): RegisteredPostType | undefined {
  throw notImplementedError('P1', 'post types');
}

/** Every registered post type, core first. */
export function allPostTypes(): RegisteredPostType[] {
  throw notImplementedError('P1', 'post types');
}
