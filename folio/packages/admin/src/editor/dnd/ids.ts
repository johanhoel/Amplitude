// The dnd-kit ids of PLAN 12.7. Ids are unique per DndContext, so each surface has its own prefix: a block's
// handle on the canvas is `blk:<id>` and its list view row `row:<id>`; a container is `ctr:<id>` on the canvas
// and `lst:<id>` in the list view. Both map back to block ids in DragState.

export type DragIdKind = 'blk' | 'row' | 'lib' | 'pat' | 'med';
export type DropIdKind = 'ctr' | 'lst';
export type Surface = 'canvas' | 'list';

export const blockDragId = (blockId: string): string => `blk:${blockId}`;
export const rowDragId = (blockId: string): string => `row:${blockId}`;
export const libraryDragId = (type: string): string => `lib:${type}`;
export const patternDragId = (patternId: string): string => `pat:${patternId}`;
export const mediaDragId = (mediaId: number): string => `med:${mediaId}`;

/** The droppable of a container ('root' for the document) on a surface. */
export const dropId = (surface: Surface, containerId: string): string => `${surface === 'canvas' ? 'ctr' : 'lst'}:${containerId}`;

export interface ParsedDragId {
  kind: DragIdKind;
  value: string;
}

export interface ParsedDropId {
  surface: Surface;
  containerId: string;
}

const DRAG_KINDS: readonly string[] = ['blk', 'row', 'lib', 'pat', 'med'];

/** The kind and value of a draggable id, or null for an id this module did not make. */
export function parseDragId(id: string | number): ParsedDragId | null {
  const text = String(id);
  const colon = text.indexOf(':');
  if (colon === -1) return null;
  const kind = text.slice(0, colon);
  if (!DRAG_KINDS.includes(kind)) return null;
  return { kind: kind as DragIdKind, value: text.slice(colon + 1) };
}

/** The surface and container of a droppable id, or null. */
export function parseDropId(id: string | number): ParsedDropId | null {
  const text = String(id);
  if (text.startsWith('ctr:')) return { surface: 'canvas', containerId: text.slice(4) };
  if (text.startsWith('lst:')) return { surface: 'list', containerId: text.slice(4) };
  return null;
}
