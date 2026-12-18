// Revision compare by block id (PLAN 7.3, 12.11, D66). The word diff uses jsdiff (`diff`).
import type { BlockRegistry } from '../registry/registry.js';
import type { FolioDoc } from './types.js';

export interface BlockDiff {
  id: string;
  type: string;
  status: 'added' | 'removed' | 'changed' | 'moved' | 'same';
  /** 'Columns > Column 2 > 3' style paths for moves. */
  fromPath?: string;
  toPath?: string;
  /** Text changes, word level (jsdiff). */
  words?: Array<{ op: 'eq' | 'ins' | 'del'; text: string }>;
  /** Attribute changes ('alt', 'level'). */
  attrs?: Array<{ name: string; from: unknown; to: unknown }>;
}

/**
 * One entry per block id in either document, in the order of `to` with removed blocks at their old place.
 * `registry` gives the translatable attributes (word diffs) and the block titles of move paths; `t` translates
 * those titles.
 */
export function diffDocs(
  from: FolioDoc,
  to: FolioDoc,
  registry: Pick<BlockRegistry, 'get'>,
  t: (key: string, vars?: Record<string, string | number>) => string,
): BlockDiff[] {
  void from;
  void to;
  void registry;
  void t;
  throw new Error('diffDocs is not implemented until P2');
}
