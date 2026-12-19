// Where "Move to" may put blocks (PLAN 12.7, 12.8): the single-pointer alternative to a drag, so it lists the
// places a keyboard drag would step through (dnd's listSlots, which checks each slot with checkSlot), grouped by
// container. The same rules as a drop: canInsert with the slot's depth plus the height of the moved subtree,
// maxChildren of the new parent, minChildren of the parent they leave, never inside a moved block, and no slot
// that would change nothing.
import type { BlockRegistry } from '@folio/shared/registry';
import { listSlots } from '../dnd/slots';
import type { DocState } from '../store/doc-store';
import { narrowToSiblings } from '../store/selectors';

type DocView = Pick<DocState, 'byId' | 'children' | 'parentOf'>;

export interface MoveTarget {
  /** 'root' for the document. */
  parentId: string;
  /** Indexes in the parent's current child list, as moveBlocks takes them. */
  positions: number[];
}

/** Every container the blocks may move to, in document order (the page first), with the valid positions. */
export function moveTargets(state: DocView, registry: Pick<BlockRegistry, 'get' | 'canInsert'>, ids: readonly string[]): MoveTarget[] {
  const moving = narrowToSiblings(state, ids);
  if (moving.length === 0) return [];
  const { slots, origin } = listSlots({ state, registry }, { kind: 'move', ids: moving });
  const out: MoveTarget[] = [];
  const byParent = new Map<string, MoveTarget>();
  slots.forEach((slot, i) => {
    // The blocks' own place is in the list so a keyboard drag can return to it; here it would move nothing.
    if (i === origin) return;
    let target = byParent.get(slot.parentId);
    if (target === undefined) {
      target = { parentId: slot.parentId, positions: [] };
      byParent.set(slot.parentId, target);
      out.push(target);
    }
    target.positions.push(slot.index);
  });
  // A container is met at its first valid slot; the page stays first even when its first slots are refused.
  const root = out.findIndex((t) => t.parentId === 'root');
  if (root > 0) out.unshift(...out.splice(root, 1));
  return out;
}
