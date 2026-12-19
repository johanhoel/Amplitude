// Helpers around the block diff of the revisions screen, the restore prompt and the conflict dialog (PLAN 7.3
// BlockDiff, 12.11). The diff itself is `diffDocs` of @folio/shared/schema, with `wordDiff` for the title and the
// excerpt, so the editor and the server's compare route show the same changes.
import type { Block, FolioDoc } from '@folio/shared/schema';
import { walk } from '@folio/shared/schema';

export type { WordOp } from '@folio/shared/schema';

/** Blocks of a document by id, for the rows of a diff. */
export function blocksById(doc: FolioDoc): Map<string, Block> {
  const out = new Map<string, Block>();
  walk(doc, (block) => {
    out.set(block.id, block);
  });
  return out;
}
