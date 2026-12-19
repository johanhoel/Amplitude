// Post types for the lists (GET /api/v1/post-types, PLAN 7.4): labels in the admin language and the capability
// type that decides which capabilities a row needs (6.2).
import type { CapPost } from '@folio/shared/caps';
import type { PostSummary } from '@folio/shared/hooks';
import type { PostStatus } from '@folio/shared/schema';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../app/api';

/** The part of a post type view the lists use. */
export interface PostTypeView {
  name: string;
  labels: { singular: string; plural: string; addNew: string };
  hierarchical: boolean;
  capabilityType: 'post' | 'page';
  supports: string[];
}

export const POST_TYPES_KEY = ['post-types'] as const;

export function usePostTypes() {
  return useQuery({
    queryKey: POST_TYPES_KEY,
    queryFn: ({ signal }) => api.get<PostTypeView[]>('/post-types', { signal }),
    staleTime: 5 * 60_000,
  });
}

/** The object meta capabilities (edit_post, delete_post) check for a row (6.3). */
export function capPostOf(post: Pick<PostSummary, 'type' | 'status' | 'authorId'>, type: PostTypeView | undefined): CapPost {
  const cap: CapPost = { type: post.type, status: post.status, authorId: post.authorId };
  if (type) cap.capabilityType = type.capabilityType;
  return cap;
}

/** The editor's address for a new item of a type: /posts/new for posts, /posts/new?type=<type> otherwise. */
export function newPostPath(type: string): string {
  return type === 'post' ? '/posts/new' : `/posts/new?type=${encodeURIComponent(type)}`;
}

/** Statuses a list shows a preview for (no public address yet) rather than the post itself. */
export function needsPreview(status: PostStatus): boolean {
  return status === 'draft' || status === 'pending' || status === 'scheduled' || status === 'auto-draft';
}
