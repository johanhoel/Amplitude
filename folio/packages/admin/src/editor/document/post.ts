// The post as the editor loads it (PLAN 7.3, 7.4, 12.10): GET /api/v1/posts/:id?context=edit adds the user's
// server autosave and the lock to the Post shape. postLoad() turns it into what editor.load() takes.
import type { Post } from '@folio/shared/hooks';
import type { FolioDoc } from '@folio/shared/schema';
import type { DocFields, DocLoad, EditorMode } from '../store/doc-store';

/** The `autosave` of an edit-context post: the user's autosaves row (5.1), or null. */
export interface ServerAutosave {
  baseVersion: number;
  title: string;
  excerpt: string;
  doc: FolioDoc;
  meta: Record<string, unknown>;
  updatedAt: number;
}

/** GET /api/v1/posts/:id?context=edit (7.4). `lock` stays null until post locks land (P2). */
export interface EditPost extends Post {
  autosave: ServerAutosave | null;
  lock: unknown;
}

/** The editable fields of a post, in the DocFields shape of the store (12.3). */
export function postFields(post: Post): DocFields {
  return {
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
    // The server keeps only a hash: null means "leave the password as it is" (toolbar/save.ts postInput).
    password: null,
    terms: post.terms,
    meta: post.meta,
  };
}

/** What editor.load() takes for a post. */
export function postLoad(post: Post, mode: EditorMode = 'post'): DocLoad {
  return {
    postId: post.id,
    postType: post.type,
    mode,
    lang: post.lang,
    version: post.version,
    doc: post.doc,
    savedAt: post.updatedAt,
    fields: postFields(post),
  };
}
