// Attribute migrations (PLAN 4.4 `migrations`, 4.7 step 2, 4.9 step 4). A block whose `v` is below its
// definition's `version` runs each step from its version up; the result carries the current version.
import type { BlockRegistry } from '../registry/registry.js';
import type { BlockDef } from '../registry/types.js';
import type { Block, FolioDoc } from './types.js';

/** Thrown when a definition has no migration from a block's version. */
export class MigrationError extends Error {
  readonly blockId: string;
  readonly from: number;
  constructor(blockId: string, from: number, message: string) {
    super(message);
    this.name = 'MigrationError';
    this.blockId = blockId;
    this.from = from;
  }
}

/**
 * Returns the block with its attributes moved to `def.version`, or the same block when it is current. Inner blocks
 * are not touched. `v` is left out when the version is 1. Throws MigrationError when a step is missing and
 * whatever a migration throws.
 */
export function migrateBlock<B extends Block>(block: B, def: Pick<BlockDef, 'version' | 'migrations'>): B {
  let v = block.v ?? 1;
  if (v >= def.version) return block;
  let attrs: unknown = block.attrs;
  while (v < def.version) {
    const step = def.migrations?.find((m) => m.from === v);
    if (step === undefined) {
      throw new MigrationError(block.id, v, `No migration from version ${v} for ${block.type}`);
    }
    attrs = step.migrate(attrs);
    v += 1;
  }
  if (typeof attrs !== 'object' || attrs === null || Array.isArray(attrs)) {
    throw new MigrationError(block.id, v, `Migration of ${block.type} did not return an object`);
  }
  const out: Block = { ...block, attrs: attrs as Record<string, unknown> };
  if (def.version === 1) delete out.v;
  else out.v = def.version;
  return out as B;
}

/**
 * Migrates every known block of a document (4.9 step 4). Unknown types stay as they are. `changed` is true when
 * any block moved to a newer version.
 */
export function migrate(doc: FolioDoc, registry: Pick<BlockRegistry, 'get'>): { doc: FolioDoc; changed: boolean } {
  let changed = false;
  const visit = (blocks: Block[]): Block[] =>
    blocks.map((b) => {
      const def = registry.get(b.type);
      let next = def === undefined ? b : migrateBlock(b, def);
      if (next !== b) changed = true;
      if (b.inner !== undefined) {
        const inner = visit(b.inner);
        if (inner.some((child, i) => child !== b.inner?.[i])) next = { ...next, inner };
      }
      return next;
    });
  const blocks = visit(doc.blocks);
  return { doc: changed ? { v: 1, blocks } : doc, changed };
}
