// Drag and drop (PLAN 12.7). The editor screen wraps the inserter, the canvas, the list view and the media panel
// in EditorDnd, passes canvasDndSlots and useFileDrop's handlers to Canvas, and the inserter's items take
// useLibraryDrag, usePatternDrag and useMediaDrag.
export { EditorDnd, OPEN_ON_HOVER_MS } from './EditorDnd';
export type { EditorDndProps } from './EditorDnd';
export {
  canvasDndSlots,
  useBlockDrag,
  useContainerDrop,
  useLibraryDrag,
  useListDrop,
  useMediaDrag,
  usePatternDrag,
  useRowDrag,
} from './hooks';
export type { FolioDragData, MediaDragSource, PatternDragSource, RowDragBinding, SourceDragBinding } from './hooks';
export { useFileDrop } from './file-drop';
export type { FileDropHandlers } from './file-drop';
export { mediaBlock, mediaBlockType, mediaBlockWithAlt, uploadMedia, useBlockUpload } from './files';
export type { BlockUpload, MediaBlockType, UploadFile, UploadedMedia } from './files';
export { moveByOne, moverIds, stepSlot } from './move';
export { checkSlot, listSlots, locateSlot, resolveSlot } from './slots';
export type { Dragged, Point, Rect, Slot, SlotEnv, SlotRefusal, SlotRules } from './slots';
export { EDGE_ZONE, folioCollision, pickSlot } from './collision';
export type { SlotPick } from './collision';
export { blockDragId, dropId, libraryDragId, mediaDragId, parseDragId, parseDropId, patternDragId, rowDragId } from './ids';
export type { Surface } from './ids';
