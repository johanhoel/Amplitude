// Block ids and type names (PLAN 4.1).
import { randomId } from '../util/uuid.js';
import { BLOCK_ID_RE, BLOCK_TYPE_RE, type BlockId, type BlockType } from './types.js';

/** A new block id: `b_` and 10 random characters of [a-z0-9]. */
export function newBlockId(): BlockId {
  return `b_${randomId(10)}`;
}

export function isBlockId(s: unknown): s is BlockId {
  return typeof s === 'string' && BLOCK_ID_RE.test(s);
}

export function isBlockType(s: unknown): s is BlockType {
  return typeof s === 'string' && BLOCK_TYPE_RE.test(s);
}

/** The namespace of a block type: 'core' for 'core/paragraph', the plugin id for plugin blocks. */
export function blockNamespace(type: BlockType): string {
  const slash = type.indexOf('/');
  return slash === -1 ? type : type.slice(0, slash);
}
