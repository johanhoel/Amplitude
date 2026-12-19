// The document store (PLAN 12.3): the post being edited, normalized so an attribute change touches one object.
// Only the actions in actions.ts change byId, children, parentOf and fields, each through one immer
// produceWithPatches call, so every change can be undone. The save fields (version, dirty, savedAt, saving,
// serverErrors) are not document content: the autosave and document panels set them with the setters below,
// outside the history.
import type { PostInput } from '@folio/shared/hooks';
import { normalize } from '@folio/shared/schema';
import type { Block, BlockId, FolioDoc } from '@folio/shared/schema';
import { enablePatches, freeze } from 'immer';
import { createStore, type StoreApi } from 'zustand/vanilla';

enablePatches();

/** The post fields the editor holds next to the document (7.3 PostInput without doc and saveReason). */
export type DocFields = Required<Omit<PostInput, 'doc' | 'saveReason'>>;

export type EditorMode = 'post' | 'part' | 'pattern' | 'template';

/** One error of a 422 (4.9), kept until the next save; a blockId outlines that block. */
export interface ServerError {
  blockId?: string;
  path: string;
  code: string;
  message: string;
}

export interface DocState {
  postId: number | null;
  postType: string;
  mode: EditorMode;
  lang: string;
  /** posts.version, sent as If-Match. */
  version: number;
  byId: Record<BlockId, Omit<Block, 'inner'>>;
  /** Parent id to child ids; 'root' for the document. Every container has an entry, [] when empty. */
  children: Record<BlockId | 'root', BlockId[]>;
  /** Child id to parent id ('root'). */
  parentOf: Record<BlockId, BlockId | 'root'>;
  fields: DocFields;
  dirty: boolean;
  savedAt: number | null;
  saving: 'idle' | 'autosave' | 'save' | 'error';
  serverErrors: ServerError[];
  /** Goes up by one on every document or field change, undo and redo included; toDoc() is memoized by it. */
  rev: number;
}

/** What loadDocument takes: the post as GET /api/v1/posts/:id returns it, or a part, pattern or template. */
export interface DocLoad {
  postId?: number | null;
  postType?: string;
  mode?: EditorMode;
  lang?: string;
  version?: number;
  doc?: FolioDoc;
  fields?: Partial<DocFields>;
  savedAt?: number | null;
}

/** The fields of a post that has none set yet. */
export function emptyFields(): DocFields {
  return {
    title: '',
    slug: '',
    status: 'draft',
    publishedAt: null,
    excerpt: '',
    authorId: 0,
    parentId: null,
    menuOrder: 0,
    featuredMediaId: null,
    layout: '',
    commentStatus: 'open',
    sticky: false,
    password: null,
    terms: {},
    meta: {},
  };
}

/** The keys of DocState that hold document content: the only ones history patches may touch. */
export const CONTENT_KEYS = ['byId', 'children', 'parentOf', 'fields'] as const;
export type ContentKey = (typeof CONTENT_KEYS)[number];

/** Normalized records of a document, frozen so immer never walks them again. */
export function normalizedState(doc: FolioDoc | readonly Block[]): Pick<DocState, 'byId' | 'children' | 'parentOf'> {
  const n = normalize(doc);
  return freeze({ byId: n.byId, children: n.children, parentOf: n.parentOf }, true);
}

export function initialDocState(load: DocLoad = {}): DocState {
  return {
    postId: load.postId ?? null,
    postType: load.postType ?? 'post',
    mode: load.mode ?? 'post',
    lang: load.lang ?? 'en',
    version: load.version ?? 0,
    ...normalizedState(load.doc ?? { v: 1, blocks: [] }),
    fields: freeze({ ...emptyFields(), ...load.fields }, true),
    dirty: false,
    savedAt: load.savedAt ?? null,
    saving: 'idle',
    serverErrors: [],
    rev: 0,
  };
}

export type DocStore = StoreApi<DocState>;

export function createDocStore(load?: DocLoad): DocStore {
  return createStore<DocState>()(() => initialDocState(load));
}

/** Setters for the save fields. They do not touch the document and are not in the history. */
export function docMeta(store: DocStore) {
  return {
    /** After a successful save or autosave: the new version and time, and the document is clean again. */
    markSaved(version: number, savedAt: number): void {
      store.setState({ version, savedAt, dirty: false, saving: 'idle', serverErrors: [] });
    },
    setSaving(saving: DocState['saving']): void {
      store.setState({ saving });
    },
    setVersion(version: number): void {
      store.setState({ version });
    },
    setServerErrors(serverErrors: ServerError[]): void {
      store.setState({ serverErrors });
    },
    setDirty(dirty: boolean): void {
      store.setState({ dirty });
    },
  };
}
