// Attribute migrations (PLAN 4.4 `migrations`, 4.7 step 2, 4.9 step 4). A block whose `v` is below its
// definition's `version` runs each step from its version up; the result carries the current version.
import type { BlockRegistry } from '../registry/registry.js';
import type { BlockDef } from '../registry/types.js';
import type { Block, FolioDoc } from './types.js';

/**
 * Thrown when a block cannot be moved to its definition's version: a step is missing, a migration threw (its
 * error is `cause`) or returned something other than an object. `path` is set by migrate() ('blocks[2].inner[0]'),
 * so the save pipeline can answer a 422 that points at the block.
 */
export class MigrationError extends Error {
  readonly blockId: string;
  readonly from: number;
  path: string | undefined;
  constructor(blockId: string, from: number, message: string, options?: { cause?: unknown; path?: string }) {
    super(message, options?.cause === undefined ? undefined : { cause: options.cause });
    this.name = 'MigrationError';
    this.blockId = blockId;
    this.from = from;
    this.path = options?.path;
  }
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/**
 * Returns the block with its attributes moved to `def.version`, or the same block when it is current (or newer).
 * Inner blocks are not touched, and neither are the block's own attributes: each migration gets a copy. `v` is
 * left out when the version is 1. Throws MigrationError.
 */
export function migrateBlock<B extends Block>(block: B, def: Pick<BlockDef, 'version' | 'migrations'>): B {
  let v = block.v ?? 1;
  if (v >= def.version) return block;
  let attrs: unknown = structuredClone(block.attrs);
  while (v < def.version) {
    const step = def.migrations?.find((m) => m.from === v);
    if (step === undefined) {
      throw new MigrationError(block.id, v, `No migration from version ${v} for ${block.type}`);
    }
    try {
      attrs = step.migrate(attrs);
    } catch (error) {
      throw new MigrationError(block.id, v, `Migration from version ${v} of ${block.type} failed`, { cause: error });
    }
    if (!isPlainObject(attrs)) {
      throw new MigrationError(block.id, v, `Migration from version ${v} of ${block.type} did not return an object`);
    }
    v += 1;
  }
  const out: Block = { ...block, attrs: attrs as Record<string, unknown> };
  if (def.version === 1) delete out.v;
  else out.v = def.version;
  return out as B;
}

/**
 * Migrates every known block of a document (4.9 step 4). Unknown types stay as they are, and so does the input.
 * `changed` is true when any block moved to a newer version. A MigrationError carries the block's path.
 */
export function migrate(doc: FolioDoc, registry: Pick<BlockRegistry, 'get'>): { doc: FolioDoc; changed: boolean } {
  let changed = false;
  const visit = (blocks: Block[], base: string): Block[] =>
    blocks.map((b, i) => {
      const path = base === '' ? `blocks[${i}]` : `${base}.inner[${i}]`;
      const def = registry.get(b.type);
      let next: Block;
      try {
        next = def === undefined ? b : migrateBlock(b, def);
      } catch (error) {
        if (error instanceof MigrationError) error.path = path;
        throw error;
      }
      if (next !== b) changed = true;
      if (b.inner !== undefined) {
        const inner = visit(b.inner, path);
        if (inner.some((child, k) => child !== b.inner?.[k])) next = { ...next, inner };
      }
      return next;
    });
  const blocks = visit(doc.blocks, '');
  return { doc: changed ? { v: 1, blocks } : doc, changed };
}
