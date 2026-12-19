// Where a drag would drop (PLAN 12.7). locateSlot reads a container's children rects and gives the slot under
// the pointer; checkSlot applies the same rules as the store's insert and move actions (canInsert with the depth
// of the slot plus the height of the dragged subtree, maxChildren, minChildren, LIMITS), and also refuses a slot
// inside a dragged block and one that would not move anything. resolveSlot is the two together.
import { containerOrientation, type BlockRegistry, type Orientation } from '@folio/shared/registry';
import { LIMITS, type Block } from '@folio/shared/schema';
import type { Slot } from '../store/actions';
import type { DocState } from '../store/doc-store';
import {
  blockCount,
  getChildren,
  getDepth,
  getSubtreeHeight,
  isContainerBlock,
  isWithin,
  narrowToSiblings,
} from '../store/selectors';

export type { Slot } from '../store/actions';

export interface Point {
  x: number;
  y: number;
}

/** A box in viewport coordinates (DOMRect has these). */
export interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** What is being dragged: blocks already in the document, or new blocks (library, pattern, media, files). */
export type Dragged = { kind: 'move'; ids: readonly string[] } | { kind: 'insert'; blocks: readonly Block[] };

export type SlotRefusal =
  | 'not_allowed'
  | 'too_deep'
  | 'too_many_blocks'
  | 'max_children'
  | 'min_children'
  | 'inside_itself'
  | 'no_op';

type DocView = Pick<DocState, 'byId' | 'children' | 'parentOf'>;

/** The document and the block rules: enough to check a slot. */
export interface SlotRules {
  state: DocView;
  registry: Pick<BlockRegistry, 'get' | 'canInsert'>;
}

/** The rules plus the geometry of one surface (the canvas or the list view). */
export interface SlotEnv extends SlotRules {
  /** A block's box on the surface: its root element on the canvas, its row and open subtree in the list view. */
  rect(id: string): Rect | undefined;
  /** The axis of a container's children on the surface. */
  orientation(containerId: string): Orientation;
  /** Right-to-left content: a horizontal container starts at its right edge. */
  rtl?: boolean;
  /**
   * True when the point is in a container's edge zone, where it belongs to the parent container (12.7). Default:
   * within EDGE_ZONE of any side of the container's rect. The list view, whose nested rows share their bottom
   * edges, uses the top edge and the inline-start strip of the row instead.
   */
  inEdge?(containerId: string, point: Point): boolean;
}

/** The axis of a container's children as its definition gives it; 'root' and unknown types are vertical. */
export function containerAxis(rules: SlotRules, containerId: string): Orientation {
  if (containerId === 'root') return 'vertical';
  const rec = rules.state.byId[containerId];
  const def = rec === undefined ? undefined : rules.registry.get(rec.type);
  if (def === undefined || rec === undefined) return 'vertical';
  return containerOrientation(def, rec.attrs) ?? 'vertical';
}

const midY = (r: Rect) => (r.top + r.bottom) / 2;
const midX = (r: Rect) => (r.left + r.right) / 2;
const spansY = (r: Rect, y: number) => r.top <= y && y <= r.bottom;

function distanceY(r: Rect, y: number): number {
  return y < r.top ? r.top - y : y > r.bottom ? y - r.bottom : 0;
}

function distanceX(r: Rect, x: number): number {
  return x < r.left ? r.left - x : x > r.right ? x - r.right : 0;
}

/**
 * The slot under the pointer in one container, from its children's rects alone. Vertical: the child whose rect
 * spans the pointer's y (else the nearest), then its top or bottom half. Horizontal, where children may wrap onto
 * several lines: the nearest child, children on the pointer's line first, then its start or end half on the
 * inline axis. An empty container is one slot, index 0; children without a rect (a collapsed list view row) are
 * passed over, and when none has one the slot is after the last child.
 */
export function locateSlot(container: string, pointer: Point, env: SlotEnv): Slot {
  const kids = getChildren(env.state, container);
  if (kids.length === 0) return { parentId: container, index: 0 };
  const measured: { index: number; rect: Rect }[] = [];
  kids.forEach((id, index) => {
    const rect = env.rect(id);
    if (rect !== undefined) measured.push({ index, rect });
  });
  if (measured.length === 0) return { parentId: container, index: kids.length };

  if (env.orientation(container) === 'vertical') {
    let hit = measured.find((m) => spansY(m.rect, pointer.y));
    if (hit === undefined) {
      hit = measured.reduce((best, m) => (distanceY(m.rect, pointer.y) < distanceY(best.rect, pointer.y) ? m : best));
    }
    return { parentId: container, index: pointer.y < midY(hit.rect) ? hit.index : hit.index + 1 };
  }

  const line = measured.filter((m) => spansY(m.rect, pointer.y));
  const pool = line.length > 0 ? line : measured;
  const distance = (r: Rect) =>
    line.length > 0 ? distanceX(r, pointer.x) : Math.hypot(distanceX(r, pointer.x), distanceY(r, pointer.y));
  const hit = pool.reduce((best, m) => (distance(m.rect) < distance(best.rect) ? m : best));
  const startHalf = env.rtl === true ? pointer.x > midX(hit.rect) : pointer.x < midX(hit.rect);
  return { parentId: container, index: startHalf ? hit.index : hit.index + 1 };
}

/** Levels below a new block: 0 for a leaf or an empty container. */
export function heightOf(block: Block): number {
  let h = 0;
  for (const kid of block.inner ?? []) h = Math.max(h, 1 + heightOf(kid));
  return h;
}

function countOf(blocks: readonly Block[]): number {
  let n = 0;
  for (const b of blocks) n += 1 + countOf(b.inner ?? []);
  return n;
}

/** The moved blocks as the store's moveBlocks takes them: known, outermost, siblings, in order. */
export function movingIds(rules: SlotRules, dragged: Dragged): string[] {
  return dragged.kind === 'move' ? narrowToSiblings(rules.state, dragged.ids) : [];
}

/**
 * Where a same-parent move lands among the children that stay: two slots with the same value give the same
 * order. For another parent, or new blocks, it is the slot's index.
 */
export function effectiveIndex(rules: SlotRules, slot: Slot, moving: readonly string[]): number {
  const kids = getChildren(rules.state, slot.parentId);
  const index = Math.max(0, Math.min(slot.index, kids.length));
  const first = moving[0];
  if (first === undefined || rules.state.parentOf[first] !== slot.parentId) return index;
  return index - moving.filter((id) => kids.indexOf(id) < index).length;
}

function isNoOp(rules: SlotRules, slot: Slot, moving: readonly string[]): boolean {
  const first = moving[0];
  if (first === undefined || rules.state.parentOf[first] !== slot.parentId) return false;
  const kids = getChildren(rules.state, slot.parentId);
  const staying = kids.filter((k) => !moving.includes(k));
  const at = effectiveIndex(rules, slot, moving);
  const next = [...staying.slice(0, at), ...moving, ...staying.slice(at)];
  return next.every((id, i) => id === kids[i]);
}

/** True when every block under `block` may sit where it is once `block` is at `depth`. */
function innerFits(rules: SlotRules, block: Block, depth: number): boolean {
  for (const kid of block.inner ?? []) {
    if (!rules.registry.canInsert(block.type, kid.type, depth + 1)) return false;
    if (!innerFits(rules, kid, depth + 1)) return false;
  }
  return true;
}

/**
 * Why the dragged blocks may not go into `slot`, or null when they may. The order of the checks: a slot inside a
 * dragged block, a slot that moves nothing, then the rules of the store's actions.
 */
export function checkSlot(slot: Slot, dragged: Dragged, rules: SlotRules): SlotRefusal | null {
  const { state, registry } = rules;
  const parentId = slot.parentId;
  const parentType = parentId === 'root' ? 'root' : state.byId[parentId]?.type;
  if (parentType === undefined || !isContainerBlock(state, parentId)) return 'not_allowed';

  const moving = movingIds(rules, dragged);
  if (dragged.kind === 'move') {
    if (moving.length === 0) return 'not_allowed';
    if (parentId !== 'root' && moving.some((id) => isWithin(state, parentId, id))) return 'inside_itself';
    if (isNoOp(rules, slot, moving)) return 'no_op';
  }

  const slotDepth = getDepth(state, parentId) + 1;
  const parentDef = parentType === 'root' ? undefined : registry.get(parentType);
  const entries: { type: string; height: number; block?: Block }[] =
    dragged.kind === 'move'
      ? moving.map((id) => ({ type: state.byId[id]?.type ?? '', height: getSubtreeHeight(state, id) }))
      : dragged.blocks.map((block) => ({ type: block.type, height: heightOf(block), block }));

  for (const entry of entries) {
    if (slotDepth + entry.height > LIMITS.depth) return 'too_deep';
    if (registry.get(entry.type) !== undefined) {
      if (!registry.canInsert(parentType, entry.type, slotDepth + entry.height)) return 'not_allowed';
    } else {
      // An unknown type (inactive plugin) moves where any block may go and is never inserted.
      const open =
        parentType === 'root' ||
        (parentDef?.container !== undefined &&
          parentDef.container.allowedChildren === undefined &&
          !(parentDef.container.deniedChildren ?? []).includes(entry.type));
      if (dragged.kind !== 'move' || !open) return 'not_allowed';
    }
    if (entry.block !== undefined && !innerFits(rules, entry.block, slotDepth)) return 'not_allowed';
  }

  const max = parentDef?.container?.maxChildren;
  if (max !== undefined) {
    const staying = getChildren(state, parentId).filter((k) => !moving.includes(k)).length;
    if (staying + entries.length > max) return 'max_children';
  }

  if (dragged.kind === 'move') {
    const from = state.parentOf[moving[0] as string];
    if (from !== undefined && from !== parentId && from !== 'root') {
      const fromType = state.byId[from]?.type;
      const min = fromType === undefined ? undefined : registry.get(fromType)?.container?.minChildren;
      if (min !== undefined && getChildren(state, from).length - moving.length < min) return 'min_children';
    }
  } else if (blockCount(state) + countOf(dragged.blocks) > LIMITS.blocks) {
    return 'too_many_blocks';
  }
  return null;
}

/** The slot under the pointer in `container`, or null when the dragged blocks may not go there (PLAN 12.7). */
export function resolveSlot(container: string, pointer: Point, dragged: Dragged, env: SlotEnv): Slot | null {
  const slot = locateSlot(container, pointer, env);
  return checkSlot(slot, dragged, env) === null ? slot : null;
}

/**
 * The 1-based position the first dragged block has after a drop at `slot`, and how many blocks the parent then
 * holds: what the announcements say.
 */
export function positionAfterDrop(rules: SlotRules, slot: Slot, dragged: Dragged): { position: number; count: number } {
  const kids = getChildren(rules.state, slot.parentId);
  const moving = movingIds(rules, dragged);
  const added = dragged.kind === 'move' ? moving.length : dragged.blocks.length;
  const sameParent = moving.length > 0 && rules.state.parentOf[moving[0] as string] === slot.parentId;
  return {
    position: effectiveIndex(rules, slot, moving) + 1,
    count: sameParent ? kids.length : kids.length + added,
  };
}

/** A block's place now: its 1-based position and its parent's child count. */
export function currentPosition(rules: SlotRules, id: string): { parentId: string; position: number; count: number } {
  const parentId = rules.state.parentOf[id] ?? 'root';
  const kids = getChildren(rules.state, parentId);
  return { parentId, position: kids.indexOf(id) + 1, count: kids.length };
}

/**
 * Every slot the dragged blocks may go to, in document order: each container's slots with its children's own
 * slots between them, so stepping through the list enters and leaves containers. Slots that give the same order
 * are listed once, and the blocks' own place is in the list (`origin`) so the keyboard can come back to it.
 */
export function listSlots(rules: SlotRules, dragged: Dragged): { slots: Slot[]; origin: number } {
  const moving = movingIds(rules, dragged);
  const slots: Slot[] = [];
  let origin = -1;
  let lastKey = '';
  const add = (slot: Slot, isOrigin: boolean) => {
    const key = `${slot.parentId}:${effectiveIndex(rules, slot, moving)}`;
    if (key === lastKey) return;
    lastKey = key;
    if (isOrigin) origin = slots.length;
    slots.push(slot);
  };
  const visit = (container: string) => {
    const kids = getChildren(rules.state, container);
    for (let i = 0; i <= kids.length; i++) {
      const slot = { parentId: container, index: i };
      const refusal = checkSlot(slot, dragged, rules);
      if (refusal === null) add(slot, false);
      else if (refusal === 'no_op' && origin === -1) add(slot, true);
      const kid = kids[i];
      if (kid !== undefined && !moving.includes(kid) && isContainerBlock(rules.state, kid)) visit(kid);
    }
  };
  visit('root');
  return { slots, origin };
}
