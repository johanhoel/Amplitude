// The draggables and droppables of PLAN 12.7, for the modules that show them: one useDraggable per block whose
// activator is its six-dot handle (`blk:`), one droppable per container (`ctr:`), the list view's rows (`row:`)
// and containers (`lst:`), and the inserter's library (`lib:`), pattern (`pat:`) and media (`med:`) items.
import { useDraggable, useDroppable, type DraggableAttributes, type DraggableSyntheticListeners } from '@dnd-kit/core';
import type { Block } from '@folio/shared/schema';
import { useCallback, useMemo } from 'react';
import { useT } from '../../app/i18n';
import type { BlockDragBinding, ContainerDropBinding, ShellSlots } from '../canvas/BlockShell';
import { useUiState } from '../store/selectors';
import { blockDragId, dropId, libraryDragId, mediaDragId, patternDragId, rowDragId } from './ids';
import { useDndRuntime } from './runtime';

/** What a draggable carries for EditorDnd (dnd-kit `data`). */
export interface FolioDragData {
  /** The new blocks a library, pattern or media item inserts; made when the drag starts. */
  blocks?(): Block[];
  /** The chip's title, when it is not the block type's (a pattern's name, a file name). */
  title?: string;
  /** IconKey for the chip. */
  icon?: string;
  /** Synced pattern (`pat:`): the blocks are one core/pattern-ref. */
  synced?: boolean;
  /** Media item (`med:`): its MIME type picks the block. */
  mime?: string;
  /** Media item (`med:`): the alt text an image block takes, as a click insert does. */
  alt?: string;
}

/** True when the block is one of the blocks being dragged: it fades in place. */
function useIsDragged(blockId: string): boolean {
  return useUiState((s) => s.drag !== null && s.drag.source.kind === 'blocks' && s.drag.source.ids.includes(blockId));
}

/**
 * The canvas draggable of one block (`blk:<id>`); BlockShell puts its activator on the drag handle. It runs in
 * BlockDragSource, which renders whenever dnd-kit's context changes: the binding keeps its identity unless the
 * draggable itself changes, so the handle does not render with it.
 */
export function useBlockDrag(blockId: string): BlockDragBinding {
  const t = useT();
  const { setNodeRef, setActivatorNodeRef, listeners, attributes } = useDraggable({
    id: blockDragId(blockId),
    attributes: { roleDescription: t('editor.dnd.role_description') },
  });
  return useMemo(() => ({ setNodeRef, setActivatorNodeRef, listeners, attributes }), [setNodeRef, setActivatorNodeRef, listeners, attributes]);
}

/**
 * The canvas droppable of a container or of the page (`ctr:<id>`), covering its children's area. It runs in
 * ContainerDrop, which renders whenever dnd-kit's context changes.
 */
export function useContainerDrop(containerId: string): ContainerDropBinding {
  const runtime = useDndRuntime();
  const { setNodeRef } = useDroppable({ id: dropId('canvas', containerId) });
  const ref = useCallback(
    (element: HTMLElement | null) => {
      setNodeRef(element);
      runtime?.setDropNode('canvas', containerId, element);
    },
    [setNodeRef, runtime, containerId],
  );
  return useMemo(() => ({ setNodeRef: ref }), [ref]);
}

/** The ShellSlots hooks of the canvas (Canvas `slots`). The same functions for the life of the page. */
export const canvasDndSlots: Pick<ShellSlots, 'useBlockDrag' | 'useContainerDrop'> = Object.freeze({
  useBlockDrag,
  useContainerDrop,
});

export interface RowDragBinding {
  /** On the row's item (`<li>`): the rows' rects and the drag's node. */
  setItemRef(element: HTMLElement | null): void;
  /** On the row itself: it is the activator, so Space on a focused row lifts the block. */
  setActivatorRef(element: HTMLElement | null): void;
  listeners: DraggableSyntheticListeners;
  /** The keyboard instructions' id for the row's aria-describedby. */
  describedBy: string | undefined;
  isDragging: boolean;
}

/** A list view row's draggable (`row:<id>`). */
export function useRowDrag(blockId: string): RowDragBinding {
  const runtime = useDndRuntime();
  const { setNodeRef, setActivatorNodeRef, listeners, attributes } = useDraggable({ id: rowDragId(blockId) });
  const isDragging = useIsDragged(blockId);
  const setItemRef = useCallback(
    (element: HTMLElement | null) => {
      setNodeRef(element);
      runtime?.setRowNode(blockId, element);
    },
    [setNodeRef, runtime, blockId],
  );
  const describedBy = (attributes as Partial<DraggableAttributes>)['aria-describedby'];
  return useMemo(
    () => ({ setItemRef, setActivatorRef: setActivatorNodeRef, listeners, describedBy, isDragging }),
    [setItemRef, setActivatorNodeRef, listeners, describedBy, isDragging],
  );
}

/** A list view container's droppable (`lst:<id>`), or the whole tree's with 'root'. */
export function useListDrop(containerId: string): (element: HTMLElement | null) => void {
  const runtime = useDndRuntime();
  const { setNodeRef } = useDroppable({ id: dropId('list', containerId) });
  return useCallback(
    (element: HTMLElement | null) => {
      setNodeRef(element);
      runtime?.setDropNode('list', containerId, element);
    },
    [setNodeRef, runtime, containerId],
  );
}

export interface SourceDragBinding {
  setNodeRef(element: HTMLElement | null): void;
  listeners: DraggableSyntheticListeners;
  attributes: DraggableAttributes;
  isDragging: boolean;
}

function useSourceDrag(id: string, data: FolioDragData): SourceDragBinding {
  const t = useT();
  const { setNodeRef, listeners, attributes, isDragging } = useDraggable({
    id,
    data,
    attributes: { roleDescription: t('editor.dnd.role_description') },
  });
  return { setNodeRef, listeners, attributes, isDragging };
}

/** An inserter Blocks tab item (`lib:<type>`): drops the type's defaults with its default children. */
export function useLibraryDrag(type: string): SourceDragBinding {
  return useSourceDrag(libraryDragId(type), useMemo(() => ({}), []));
}

export interface PatternDragSource {
  /** The pattern id, or the translation group of a synced pattern. */
  id: string;
  synced: boolean;
  /** The translated pattern name, shown on the chip. */
  title: string;
  /** New blocks for one drop: cloneWithNewIds(pattern.doc).blocks, or one core/pattern-ref for a synced pattern. */
  blocks(): Block[];
}

/** An inserter Patterns tab item (`pat:<id>`). */
export function usePatternDrag(pattern: PatternDragSource): SourceDragBinding {
  const { synced, title, blocks } = pattern;
  const data = useMemo<FolioDragData>(() => ({ synced, title, blocks, icon: 'layout-template' }), [synced, title, blocks]);
  return useSourceDrag(patternDragId(pattern.id), data);
}

export interface MediaDragSource {
  id: number;
  mime: string;
  /** The media title, shown on the chip. */
  title: string;
  /** The media alt text; an image block dropped for it keeps it. */
  alt?: string;
}

/** An inserter Media tab item (`med:<mediaId>`): drops an image, video, audio or file block for it. */
export function useMediaDrag(media: MediaDragSource): SourceDragBinding {
  const { mime, title, alt } = media;
  const data = useMemo<FolioDragData>(() => (alt !== undefined ? { mime, title, alt } : { mime, title }), [mime, title, alt]);
  return useSourceDrag(mediaDragId(media.id), data);
}
