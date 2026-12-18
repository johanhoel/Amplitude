// The block registry (PLAN 4.4). The server keeps one per process (AppDeps.registry); the editor keeps one per
// page load, filled from the core blocks and GET /api/v1/blocks.
import { isBlockType } from '../schema/ids.js';
import { LIMITS, type BlockType } from '../schema/types.js';
import type { BlockDef } from './types.js';

/** Thrown by BlockRegistry.register. `code` is stable for callers that report plugin errors. */
export class BlockRegistryError extends Error {
  readonly code: 'duplicate_block_type' | 'invalid_block_type';
  readonly blockType: string;
  constructor(code: BlockRegistryError['code'], blockType: string, message: string) {
    super(message);
    this.name = 'BlockRegistryError';
    this.code = code;
    this.blockType = blockType;
  }
}

export class BlockRegistry {
  readonly #defs = new Map<BlockType, BlockDef>();
  readonly #owners = new Map<BlockType, string>();

  /** Adds a definition. `owner` is the plugin id. Throws on a duplicate or malformed type. */
  register(def: BlockDef, owner?: string): void {
    if (!isBlockType(def.type)) {
      throw new BlockRegistryError('invalid_block_type', String(def.type), `Block type "${String(def.type)}" is not valid`);
    }
    if (this.#defs.has(def.type)) {
      throw new BlockRegistryError('duplicate_block_type', def.type, `Block type "${def.type}" is already registered`);
    }
    this.#defs.set(def.type, def);
    if (owner !== undefined) this.#owners.set(def.type, owner);
  }

  unregister(type: BlockType): void {
    this.#defs.delete(type);
    this.#owners.delete(type);
  }

  /** Removes every definition a plugin registered. */
  unregisterOwner(owner: string): void {
    for (const [type, o] of [...this.#owners]) {
      if (o === owner) this.unregister(type);
    }
  }

  get(type: BlockType): BlockDef | undefined {
    return this.#defs.get(type);
  }

  /** The plugin id that registered a type; undefined for core blocks and unknown types. */
  ownerOf(type: BlockType): string | undefined {
    return this.#owners.get(type);
  }

  /** Every definition, in registration order. */
  all(): BlockDef[] {
    return [...this.#defs.values()];
  }

  /**
   * True when `child` may go into `parent` at `depth` (the depth the child would have; root children are 1):
   * the depth is at most LIMITS.depth, the parent is 'root' or a container, the child's allowedParents (if set)
   * holds the parent, and the parent's allowedChildren (if set) holds the child and its deniedChildren does not.
   * Types that are not registered are opaque: nothing can be inserted as them or into them.
   */
  canInsert(parent: BlockType | 'root', child: BlockType, depth: number): boolean {
    if (!Number.isInteger(depth) || depth < 1 || depth > LIMITS.depth) return false;
    const childDef = this.#defs.get(child);
    if (childDef === undefined) return false;
    if (childDef.allowedParents !== undefined && !childDef.allowedParents.includes(parent)) return false;
    if (parent === 'root') return true;
    const parentDef = this.#defs.get(parent);
    if (parentDef?.container === undefined) return false;
    const { allowedChildren, deniedChildren } = parentDef.container;
    if (allowedChildren !== undefined && !allowedChildren.includes(child)) return false;
    if (deniedChildren !== undefined && deniedChildren.includes(child)) return false;
    return true;
  }
}
