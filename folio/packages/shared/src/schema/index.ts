// @folio/shared/schema (PLAN 4.1, 4.3): document types, ids, tree helpers, validation, limits, migrations,
// revision diffs and text to blocks.
export { BLOCK_ID_RE, BLOCK_TYPE_RE, LIMITS, POST_STATUSES } from './types.js';
export type { Block, BlockId, BlockType, FolioDoc, NormalizedDoc, PostStatus } from './types.js';
export {
  ANCHOR_RE,
  CLASS_NAME_RE,
  FONT_SIZE_SLUG_RE,
  HEX_COLOR_RE,
  MAX_CLASS_NAMES,
  PALETTE_SLUG_RE,
  SPACE_REFS,
  STYLE_ATTR_KEYS,
  colorRefSchema,
  isClassList,
  isColorRef,
  spaceRefSchema,
  styleAttrShapes,
  styleAttrsSchema,
} from './style.js';
export type { BlockWidth, ColorRef, Device, SpaceRef, StyleAttrs, Supports, TextAlign } from './style.js';
export { blockNamespace, isBlockId, isBlockType, newBlockId } from './ids.js';
export {
  cloneWithNewIds,
  collectMediaIds,
  collectPatternRefs,
  denormalize,
  findById,
  normalize,
  translatableText,
  walk,
} from './tree.js';
export type { WalkInfo } from './tree.js';
export { docBytes, folioDocSchema, formatPath, parseDocument, pathSegments, validateTree } from './validate.js';
export type { DocIssue, DocIssueCode, ParseDocumentResult } from './validate.js';
export { MigrationError, migrate, migrateBlock } from './migrate.js';
export { diffDocs, wordDiff } from './diff.js';
export type { BlockDiff, WordOp } from './diff.js';
export { textToBlocks } from './text-to-blocks.js';
