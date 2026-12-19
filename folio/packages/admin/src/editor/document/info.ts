// What the document panel shows next to the editable fields (PLAN 12.9): the post's link and author, whether it
// has a password, its post type's registry entry and the theme's layouts. None of it is document content, so it
// lives in a small store per editor instead of the history, like the toolbar's save state.
import type { Post } from '@folio/shared/hooks';
import { useStore } from 'zustand';
import { createStore, type StoreApi } from 'zustand/vanilla';
import { useEditor } from '../store/context';
import type { Editor } from '../store/editor';

/** One entry of GET /api/v1/post-types (7.4): labels in the admin language. */
export interface PostTypeInfo {
  name: string;
  labels: { singular: string; plural: string; addNew: string };
  public: boolean;
  hierarchical: boolean;
  supports: string[];
  capabilityType: 'post' | 'page';
  taxonomies: string[];
}

/** One layout of GET /api/v1/theme (8.6): `postTypes` limits it to some types. */
export interface ThemeLayout {
  key: string;
  label: string;
  postTypes?: string[];
}

/** GET /api/v1/theme, the parts the editor uses (7.4). */
export interface ThemeInfo {
  id: string;
  tokens: Record<string, unknown>;
  layouts: ThemeLayout[];
  cssUrls: string[];
}

export interface DocumentInfo {
  /** The post's address on the site as the server last gave it. */
  link: string;
  /** The slug `link` was built with. */
  savedSlug: string;
  authorName: string;
  /** The stored post has a password (the server keeps only its hash). */
  hasPassword: boolean;
  createdAt: number | null;
  postType: PostTypeInfo | null;
  layouts: ThemeLayout[];
  /** The site's address in the post's language, from GET /api/v1/editor/context. */
  homeUrl: string;
}

const stores = new WeakMap<Editor, StoreApi<DocumentInfo>>();

function emptyInfo(): DocumentInfo {
  return { link: '', savedSlug: '', authorName: '', hasPassword: false, createdAt: null, postType: null, layouts: [], homeUrl: '' };
}

export function documentInfo(editor: Editor): StoreApi<DocumentInfo> {
  let store = stores.get(editor);
  if (store === undefined) {
    store = createStore<DocumentInfo>()(emptyInfo);
    stores.set(editor, store);
  }
  return store;
}

export function setDocumentInfo(editor: Editor, patch: Partial<DocumentInfo>): void {
  documentInfo(editor).setState(patch);
}

export function useDocumentInfo<T>(selector: (s: DocumentInfo) => T): T {
  return useStore(documentInfo(useEditor()), selector);
}

/** Core's post types before the registry has loaded: what PLAN 6.2 gives post and page. */
const CORE_SUPPORTS: Readonly<Record<string, readonly string[]>> = {
  post: ['title', 'editor', 'excerpt', 'featured_image', 'comments', 'revisions', 'author'],
  page: ['title', 'editor', 'excerpt', 'featured_image', 'comments', 'revisions', 'author', 'page_attributes', 'templates'],
};

/** True when the post type supports a feature ('excerpt', 'featured_image', 'comments', 'revisions', ...). */
export function supportsFeature(info: Pick<DocumentInfo, 'postType'>, postType: string, feature: string): boolean {
  const list = info.postType?.supports ?? CORE_SUPPORTS[postType] ?? CORE_SUPPORTS['post'] ?? [];
  return list.includes(feature);
}

/** The theme's layouts this post type may use: those without `postTypes`, and those that list it. */
export function layoutsFor(layouts: readonly ThemeLayout[], postType: string): ThemeLayout[] {
  return layouts.filter((l) => l.postTypes === undefined || l.postTypes.length === 0 || l.postTypes.includes(postType));
}

/** The capability set of the post type (6.2): pages use the *_pages capabilities, every other type *_posts. */
export function capabilityTypeOf(info: Pick<DocumentInfo, 'postType'>, postType: string): 'post' | 'page' {
  return info.postType?.capabilityType ?? (postType === 'page' ? 'page' : 'post');
}

/** The parts of a post the panel shows but does not edit. */
export function infoFromPost(post: Pick<Post, 'link' | 'slug' | 'authorName' | 'hasPassword' | 'createdAt'>): Partial<DocumentInfo> {
  return { link: post.link, savedSlug: post.slug, authorName: post.authorName, hasPassword: post.hasPassword, createdAt: post.createdAt };
}
