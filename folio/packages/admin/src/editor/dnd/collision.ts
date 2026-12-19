// Which container a pointer drag is over (PLAN 12.7, folioCollision). The innermost container under the pointer
// wins, except that within 12 px of a container's own edge the pointer belongs to its parent, so "after the
// columns block" can be reached. When that container refuses the dragged blocks, the next one outward is tried,
// up to the root: a section dropped over a column lands next to the columns block.
import type { CollisionDetection } from '@dnd-kit/core';
import { getAncestors, getDepth } from '../store/selectors';
import { dropId, parseDropId, type Surface } from './ids';
import { checkSlot, locateSlot, type Dragged, type Point, type Rect, type Slot, type SlotEnv, type SlotRefusal } from './slots';

/** The width of a container's edge zone in CSS px. */
export const EDGE_ZONE = 12;

export interface SlotPick {
  /** The container the slot was looked for in (the one that refused, when nothing accepts). */
  containerId: string | null;
  slot: Slot | null;
  /** Why nothing accepts the blocks here; null with a null slot means the drop would not move anything. */
  refusal: SlotRefusal | null;
  /** The innermost container under the pointer, edge zones aside: the list view opens it after 600 ms. */
  hovered: string | null;
}

export const NO_PICK: SlotPick = Object.freeze({ containerId: null, slot: null, refusal: null, hovered: null });

/** True when the point is inside the rect and within EDGE_ZONE of one of its sides. */
export function inEdgeZone(point: Point, rect: Rect | undefined): boolean {
  if (rect === undefined) return false;
  const inside = point.x >= rect.left && point.x <= rect.right && point.y >= rect.top && point.y <= rect.bottom;
  if (!inside) return false;
  return (
    point.x - rect.left < EDGE_ZONE ||
    rect.right - point.x < EDGE_ZONE ||
    point.y - rect.top < EDGE_ZONE ||
    rect.bottom - point.y < EDGE_ZONE
  );
}

/**
 * The list view's edge zone: the top EDGE_ZONE px of a container's item and the EDGE_ZONE px strip at its
 * inline start. A nested item ends where its last child ends, so the bottom edge would hand every level to the
 * page at once; moving the pointer toward the start of the row (left in left-to-right text) leaves a container.
 */
export function inListEdgeZone(point: Point, rect: Rect | undefined, rtl = false): boolean {
  if (rect === undefined) return false;
  const inside = point.x >= rect.left && point.x <= rect.right && point.y >= rect.top && point.y <= rect.bottom;
  if (!inside) return false;
  const fromStart = rtl ? rect.right - point.x : point.x - rect.left;
  return point.y - rect.top < EDGE_ZONE || fromStart < EDGE_ZONE;
}

/**
 * The slot for a pointer over `candidates` (the containers whose drop areas hold it, any order). Tries the
 * innermost first and walks outward through its ancestors while a container refuses; a slot that would not move
 * anything stops the walk, so hovering over a block's own place never throws it into the parent.
 */
export function pickSlot(candidates: readonly string[], pointer: Point, dragged: Dragged, env: SlotEnv): SlotPick {
  if (candidates.length === 0) return NO_PICK;
  const depthOf = (id: string) => (id === 'root' ? 0 : getDepth(env.state, id));
  const known = candidates.filter((id) => id === 'root' || env.state.byId[id] !== undefined);
  if (known.length === 0) return NO_PICK;
  const hovered = known.reduce((best, id) => (depthOf(id) > depthOf(best) ? id : best));

  const inEdge = env.inEdge ?? ((id: string, point: Point) => inEdgeZone(point, env.rect(id)));
  let innermost = hovered;
  while (innermost !== 'root' && inEdge(innermost, pointer)) {
    innermost = env.state.parentOf[innermost] ?? 'root';
  }
  const chain = innermost === 'root' ? ['root'] : [innermost, ...getAncestors(env.state, innermost), 'root'];

  let refused: { containerId: string; refusal: SlotRefusal } | null = null;
  for (const containerId of chain) {
    const slot = locateSlot(containerId, pointer, env);
    const refusal = checkSlot(slot, dragged, env);
    if (refusal === null) return { containerId, slot, refusal: null, hovered };
    if (refusal === 'no_op') return { containerId, slot: null, refusal: null, hovered };
    refused ??= { containerId, refusal };
  }
  return { containerId: refused?.containerId ?? innermost, slot: null, refusal: refused?.refusal ?? null, hovered };
}

/** What folioCollision needs from the editor while a drag is on. */
export interface CollisionRuntime {
  /** What is being dragged; null outside a drag. */
  dragged: Dragged | null;
  /** The keyboard drag's current pick; null for a pointer drag. */
  keyboardPick: { pick: SlotPick; surface: Surface } | null;
  /** The drop area of a container on a surface (measured on drag start, after scroll and after resize). */
  dropRect(surface: Surface, containerId: string): Rect | undefined;
  env(surface: Surface): SlotEnv;
}

export interface CollisionData {
  pick: SlotPick;
  surface: Surface;
}

function contains(rect: Rect | undefined, p: Point): boolean {
  return rect !== undefined && p.x >= rect.left && p.x <= rect.right && p.y >= rect.top && p.y <= rect.bottom;
}

/**
 * The editor's collision detection: pointerWithin over the drop areas of the surface the pointer is on, then
 * pickSlot. It always names the surface's root droppable and carries the real container and slot in `data`, so
 * dnd-kit's `over` stays the same while the slot moves and the 250 draggables do not re-render on every move.
 */
export function folioCollision(getRuntime: () => CollisionRuntime): CollisionDetection {
  return ({ droppableContainers, pointerCoordinates }) => {
    const rt = getRuntime();
    if (rt.keyboardPick !== null) {
      const { pick, surface } = rt.keyboardPick;
      return [{ id: dropId(surface, 'root'), data: { pick, surface } satisfies CollisionData }];
    }
    if (rt.dragged === null || pointerCoordinates === null) return [];
    const hits: Record<Surface, string[]> = { canvas: [], list: [] };
    for (const container of droppableContainers) {
      const parsed = parseDropId(container.id);
      if (parsed === null) continue;
      if (contains(rt.dropRect(parsed.surface, parsed.containerId), pointerCoordinates)) {
        hits[parsed.surface].push(parsed.containerId);
      }
    }
    const surface: Surface = hits.list.length > 0 ? 'list' : 'canvas';
    if (hits[surface].length === 0) return [];
    const pick = pickSlot(hits[surface], pointerCoordinates, rt.dragged, rt.env(surface));
    return [{ id: dropId(surface, 'root'), data: { pick, surface } satisfies CollisionData }];
  };
}
