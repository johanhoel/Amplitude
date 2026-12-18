// Document types (PLAN 4.1). A post, page, synced pattern, template part or template is a FolioDoc.

/** `b_` and 10 characters of [a-z0-9], made with crypto.getRandomValues. */
export type BlockId = string;
/** `<namespace>/<name>`: 'core/paragraph', 'forms/form'. */
export type BlockType = string;

export const BLOCK_ID_RE = /^b_[a-z0-9]{10}$/;
export const BLOCK_TYPE_RE = /^[a-z0-9-]{1,32}\/[a-z0-9-]{1,48}$/;

export interface Block<A extends Record<string, unknown> = Record<string, unknown>> {
  id: BlockId;
  type: BlockType;
  /** Attribute schema version of this type; omitted means 1. */
  v?: number;
  attrs: A;
  /** Only on container types; [] when empty. */
  inner?: Block[];
}

export interface FolioDoc {
  v: 1;
  blocks: Block[];
}

export const LIMITS = {
  /** Root children are depth 1. */
  depth: 8,
  /** Blocks per document. */
  blocks: 2000,
  /** JSON.stringify(doc) in UTF-8. */
  bytes: 2 * 1024 * 1024,
  /** Characters in one text node. */
  textNode: 20000,
} as const;

/**
 * A document split into one record per block, the shape of the editor store (PLAN 12.3). `children` has an entry
 * for every block that had `inner` (and for 'root'); `parentOf` maps each block id to its parent id or 'root'.
 */
export interface NormalizedDoc {
  byId: Record<BlockId, Omit<Block, 'inner'>>;
  children: Record<BlockId | 'root', BlockId[]>;
  parentOf: Record<BlockId, BlockId | 'root'>;
}

/** Post statuses (D6). */
export const POST_STATUSES = ['auto-draft', 'draft', 'pending', 'scheduled', 'published', 'private', 'trash'] as const;
export type PostStatus = (typeof POST_STATUSES)[number];
