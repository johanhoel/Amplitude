// The one DndContext of the editor (PLAN 12.7). It wraps the inserter, the canvas, the list view and the media
// panel, so every drag follows one set of rules: the same sensors, folioCollision, resolveSlot, the drop
// indicator, the drag chip and the live region announcements. A drop is one action (moveBlocks, or insertBlocks
// for library, pattern and media drags) and one history step; the dropped blocks are selected and scrolled into
// view, and after a keyboard drag focus goes back to the moved block's handle or row.
import {
  DndContext,
  DragOverlay,
  useSensor,
  useSensors,
  type Announcements,
  type DragEndEvent,
  type DragMoveEvent,
  type DragStartEvent,
  type Translate as DragOffset,
  type UniqueIdentifier,
} from '@dnd-kit/core';
import type { Translate } from '@folio/shared/i18n';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useT } from '../../app/i18n';
import { useAnnounce } from '../../ui/LiveRegion';
import { createBlock } from '../store/actions';
import { useEditor } from '../store/context';
import type { Editor } from '../store/editor';
import { narrowToSiblings } from '../store/selectors';
import type { DragState } from '../store/ui-store';
import { cancelMessage, dropMessage, liftMessage, moveMessage, refusedMessage, type AnnounceContext } from './announcements';
import { NO_PICK, folioCollision, type CollisionData, type SlotPick } from './collision';
import { DragChip, type DragChipProps } from './DragChip';
import styles from './Dnd.module.css';
import { DropIndicator, indicatorBox } from './DropIndicator';
import { mediaBlockWithAlt, uploadMedia, type UploadFile } from './files';
import type { FolioDragData } from './hooks';
import { parseDragId, type Surface } from './ids';
import { FolioKeyboardSensor, type FolioKeyboardOptions } from './keyboard';
import { FolioPointerSensor, FolioTouchSensor } from './pointer';
import { DndRuntimeContext, createDndRuntime, type DndRuntime } from './runtime';
import { listSlots, type Dragged, type Slot } from './slots';

/** Hovering this long over a collapsed list view row opens it, so blocks can be dropped inside (12.7). */
export const OPEN_ON_HOVER_MS = 600;

/**
 * The pointer and touch sensors' options (12.7). They are constants: dnd-kit rebuilds every draggable's listeners
 * when a sensor's options change, and EditorDnd renders again on each drag start and end.
 */
const POINTER_OPTIONS = { activationConstraint: { distance: 6 } };
const TOUCH_OPTIONS = { activationConstraint: { delay: 200, tolerance: 8 } };

/** dnd-kit's own live region stays silent: the announcements go to the shell's polite region instead. */
const SILENT: Announcements = {
  onDragStart: () => undefined,
  onDragOver: () => undefined,
  onDragEnd: () => undefined,
  onDragCancel: () => undefined,
};

interface DragStart {
  dragged: Dragged;
  source: DragState['source'];
  surface: Surface;
  grabbed: string | null;
  chip: DragChipProps;
}

/** What a drag that starts with this draggable id moves or inserts; null for an id that is not the editor's. */
export function dragStartOf(editor: Editor, t: Translate, id: UniqueIdentifier, data: FolioDragData | undefined): DragStart | null {
  const parsed = parseDragId(id);
  if (parsed === null) return null;
  const { registry } = editor;
  const titleOf = (type: string) => {
    const def = registry.get(type);
    return def === undefined ? type : t(def.title);
  };
  switch (parsed.kind) {
    case 'blk':
    case 'row': {
      const s = editor.doc.getState();
      const grabbed = parsed.value;
      const rec = s.byId[grabbed];
      if (rec === undefined) return null;
      // Several selected blocks of one parent move together when one of them is grabbed.
      const sel = editor.ui.getState().selection;
      const selected = sel.kind === 'blocks' && sel.ids.includes(grabbed) ? narrowToSiblings(s, sel.ids) : [];
      const ids = selected.includes(grabbed) ? selected : [grabbed];
      return {
        dragged: { kind: 'move', ids },
        source: { kind: 'blocks', ids },
        surface: parsed.kind === 'row' ? 'list' : 'canvas',
        grabbed,
        chip: { icon: registry.get(rec.type)?.icon, title: titleOf(rec.type), count: ids.length },
      };
    }
    case 'lib': {
      const def = registry.get(parsed.value);
      if (def === undefined) return null;
      const blocks = data?.blocks?.() ?? [createBlock(registry, def.type)];
      return {
        dragged: { kind: 'insert', blocks },
        source: { kind: 'library', type: def.type },
        surface: 'canvas',
        grabbed: null,
        chip: { icon: def.icon, title: t(def.title), count: 1 },
      };
    }
    case 'pat': {
      const blocks = data?.blocks?.() ?? [];
      if (blocks.length === 0) return null;
      return {
        dragged: { kind: 'insert', blocks },
        source: { kind: 'pattern', id: parsed.value, synced: data?.synced === true },
        surface: 'canvas',
        grabbed: null,
        chip: { icon: data?.icon ?? 'layout-template', title: data?.title ?? titleOf(blocks[0]?.type ?? ''), count: 1 },
      };
    }
    case 'med': {
      const mediaId = Number(parsed.value);
      if (!Number.isInteger(mediaId) || mediaId <= 0) return null;
      const blocks = data?.blocks?.() ?? [mediaBlockWithAlt(registry, mediaId, data?.mime ?? '', data?.alt)];
      const type = blocks[0]?.type ?? 'core/file';
      return {
        dragged: { kind: 'insert', blocks },
        source: { kind: 'media', mediaId },
        surface: 'canvas',
        grabbed: null,
        chip: { icon: registry.get(type)?.icon, title: data?.title ?? titleOf(type), count: 1 },
      };
    }
    default:
      return null;
  }
}

function isKeyboardEvent(event: Event | null): boolean {
  return event !== null && typeof KeyboardEvent !== 'undefined' && event instanceof KeyboardEvent;
}

/** Focuses the element `find` returns once it is on the page (the handle comes back after the drag ends). */
function focusWhenReady(find: () => HTMLElement | null, fallback: () => void): void {
  let tries = 10;
  const attempt = () => {
    const element = find();
    if (element !== null) {
      element.focus();
      return;
    }
    tries -= 1;
    if (tries > 0) requestAnimationFrame(attempt);
    else fallback();
  };
  requestAnimationFrame(attempt);
}

/** The node dnd-kit drags (and DragOverlay starts from): the block on the canvas, its row item in the list view, the item itself. */
function draggedNode(editor: Editor, start: DragStart, event: Event | null): HTMLElement | null {
  if (start.grabbed === null) return event?.target instanceof HTMLElement ? event.target : null;
  if (start.surface === 'canvas') return editor.elements.get(start.grabbed) ?? null;
  return byData('data-fo-row', start.grabbed)();
}

const byData = (name: string, id: string) => () =>
  document.querySelector<HTMLElement>(`[${name}="${typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(id) : id}"]`);

export interface EditorDndProps {
  children: ReactNode;
  /** Uploads a file dropped from the desktop. Default: POST /api/v1/media with the post as attachTo. */
  uploadFile?: UploadFile;
}

export function EditorDnd({ children, uploadFile = uploadMedia }: EditorDndProps) {
  const editor = useEditor();
  const t = useT();
  const announce = useAnnounce();
  const [runtime] = useState<DndRuntime>(() => createDndRuntime(editor, uploadFile));
  const [chip, setChip] = useState<DragChipProps | null>(null);
  const lastKey = useRef('');
  const stepRef = useRef<(direction: -1 | 1) => DragOffset | null>(() => null);

  const announceContext = (): AnnounceContext => ({ state: editor.doc.getState(), registry: editor.registry, t });

  /** Opens a collapsed list view row after the pointer has rested on it (12.7). */
  const watchHover = (pick: SlotPick, surface: Surface) => {
    const id = surface === 'list' && pick.hovered !== 'root' ? pick.hovered : null;
    const collapsed = id !== null && editor.ui.getState().collapsed[id] === true;
    runtime.watchHover(collapsed ? id : null, OPEN_ON_HOVER_MS, (open) => {
      editor.ui.getState().setCollapsed(open, false);
      runtime.invalidate();
    });
  };

  const showPick = (pick: SlotPick, surface: Surface) => {
    const drag = editor.ui.getState().drag;
    const dragged = runtime.dragged;
    if (drag === null || dragged === null) return;
    const key = `${surface}|${pick.containerId ?? ''}|${pick.slot ? `${pick.slot.parentId}:${pick.slot.index}` : ''}|${pick.refusal ?? ''}`;
    if (key === lastKey.current) return;
    lastKey.current = key;
    editor.ui.getState().setDrag({ ...drag, slot: pick.slot, overContainer: pick.containerId, surface });
    if (pick.slot !== null) announce(moveMessage(announceContext(), dragged, pick.slot));
    else if (pick.refusal !== null && pick.containerId !== null) announce(refusedMessage(announceContext(), dragged, pick.containerId));
  };

  /** Scrolls the slot into view and gives the drag offset that puts the chip at its line. */
  const chipOffset = (slot: Slot, surface: Surface): DragOffset | null => {
    const s = editor.doc.getState();
    const kids = s.children[slot.parentId] ?? [];
    const near = kids[slot.index] ?? kids[slot.index - 1] ?? (slot.parentId === 'root' ? undefined : slot.parentId);
    const element = near === undefined ? undefined : surface === 'canvas' ? editor.elements.get(near) : byData('data-fo-row', near)();
    element?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    runtime.invalidate();
    const box = indicatorBox(slot, runtime.env(surface), runtime.dropRect(surface, slot.parentId));
    const start = runtime.activeRect;
    if (box === null || start === null) return null;
    return { x: box.left - start.left, y: box.top - start.top };
  };

  // The keyboard path: each arrow moves to the next valid slot, says where, and puts the chip there.
  useEffect(() => {
    stepRef.current = (direction) => {
      const dragged = runtime.dragged;
      const kb = runtime.keyboard;
      if (dragged === null || kb === null) return null;
      const slot = runtime.stepKeyboard(direction);
      if (slot === null) return null;
      const drag = editor.ui.getState().drag;
      if (drag !== null) editor.ui.getState().setDrag({ ...drag, slot, overContainer: slot.parentId });
      announce(moveMessage(announceContext(), dragged, slot));
      return chipOffset(slot, kb.surface);
    };
  });

  const keyboardOptions = useMemo<FolioKeyboardOptions>(() => ({ step: (direction) => stepRef.current(direction) }), []);
  const sensors = useSensors(
    useSensor(FolioPointerSensor, POINTER_OPTIONS),
    useSensor(FolioTouchSensor, TOUCH_OPTIONS),
    useSensor(FolioKeyboardSensor, keyboardOptions),
  );
  const collisionDetection = useMemo(() => folioCollision(() => runtime), [runtime]);

  // Rects are measured on drag start and again after a scroll or a resize, never on every move.
  const dragging = chip !== null;
  useEffect(() => {
    if (!dragging) return undefined;
    const onChange = () => runtime.invalidate();
    window.addEventListener('scroll', onChange, true);
    window.addEventListener('resize', onChange);
    return () => {
      window.removeEventListener('scroll', onChange, true);
      window.removeEventListener('resize', onChange);
    };
  }, [dragging, runtime]);

  useEffect(() => () => runtime.end(), [runtime]);

  const finish = () => {
    lastKey.current = '';
    runtime.end();
    editor.ui.getState().setDrag(null);
    setChip(null);
  };

  /** After a keyboard drag, focus goes back to the moved block's handle (or its list view row). */
  const refocus = (surface: Surface, id: string) => {
    if (surface === 'list') focusWhenReady(byData('data-fo-row', id), () => undefined);
    else focusWhenReady(byData('data-fo-handle', id), () => editor.ui.getState().focusBlock(id));
  };

  const onDragStart = ({ active, activatorEvent }: DragStartEvent) => {
    const start = dragStartOf(editor, t, active.id, active.data.current as FolioDragData | undefined);
    if (start === null) return;
    const keyboard = isKeyboardEvent(activatorEvent);
    runtime.begin(start.dragged, start.surface, start.grabbed);
    // dnd-kit measures the dragged node after this event; the keyboard path needs its box now to move the chip.
    const initial = active.rect.current.initial ?? draggedNode(editor, start, activatorEvent)?.getBoundingClientRect() ?? null;
    runtime.setActiveRect(initial === null ? null : { left: initial.left, top: initial.top, right: initial.right, bottom: initial.bottom });
    let slot: Slot | null = null;
    if (keyboard) {
      const { slots, origin } = listSlots({ state: editor.doc.getState(), registry: editor.registry }, start.dragged);
      runtime.startKeyboard(slots, Math.max(0, origin), start.surface);
      slot = runtime.keyboardPick?.pick.slot ?? null;
    }
    editor.ui.getState().setDrag({ source: start.source, slot, overContainer: slot?.parentId ?? null, surface: start.surface });
    setChip(start.chip);
    announce(liftMessage(announceContext(), start.dragged));
  };

  const onDragMove = ({ collisions }: DragMoveEvent) => {
    if (runtime.dragged === null || runtime.keyboard !== null) return;
    const data = collisions?.[0]?.data as CollisionData | undefined;
    const pick = data?.pick ?? NO_PICK;
    const surface = data?.surface ?? runtime.surface;
    runtime.setPick(pick, surface);
    showPick(pick, surface);
    watchHover(pick, surface);
  };

  const onDragEnd = ({ collisions }: DragEndEvent) => {
    const dragged = runtime.dragged;
    const keyboard = runtime.keyboard !== null;
    const grabbed = runtime.grabbed;
    const data = collisions?.[0]?.data as CollisionData | undefined;
    const { pick, surface } = keyboard
      ? (runtime.keyboardPick ?? { pick: NO_PICK, surface: runtime.surface })
      : data !== undefined
        ? data
        : runtime.lastPick;
    const fromSurface = runtime.keyboard?.surface ?? surface;
    finish();
    if (dragged === null) return;
    const slot = pick.slot;
    if (slot === null) {
      announce(cancelMessage(announceContext(), dragged));
      if (keyboard && grabbed !== null) refocus(fromSurface, grabbed);
      return;
    }
    const message = dropMessage(announceContext(), dragged, slot);
    const result =
      dragged.kind === 'move' ? editor.actions.moveBlocks([...dragged.ids], slot) : editor.actions.insertBlocks([...dragged.blocks], slot);
    if (!result.ok) return;
    const ui = editor.ui.getState();
    const anchor = grabbed !== null && result.ids.includes(grabbed) ? grabbed : result.ids[0];
    if (keyboard) {
      ui.selectBlocks(result.ids, anchor === undefined ? {} : { anchor });
      if (anchor !== undefined) {
        editor.elements.get(anchor)?.scrollIntoView?.({ block: 'nearest' });
        refocus(fromSurface, anchor);
      }
    } else {
      // A canvas drop focuses the block (scrolling it into view); a list view drop leaves focus in the list.
      ui.selectBlocks(result.ids, { ...(anchor === undefined ? {} : { anchor }), focus: surface === 'canvas' });
    }
    announce(message);
  };

  const onDragCancel = () => {
    const dragged = runtime.dragged;
    const keyboard = runtime.keyboard !== null;
    const grabbed = runtime.grabbed;
    const surface = runtime.keyboard?.surface ?? runtime.surface;
    finish();
    if (dragged === null) return;
    announce(cancelMessage(announceContext(), dragged));
    if (keyboard && grabbed !== null) refocus(surface, grabbed);
  };

  return (
    <DndRuntimeContext value={runtime}>
      <DndContext
        sensors={sensors}
        collisionDetection={collisionDetection}
        autoScroll={{ acceleration: 4 }}
        accessibility={{
          announcements: SILENT,
          restoreFocus: false,
          screenReaderInstructions: { draggable: t('editor.dnd.instructions') },
        }}
        onDragStart={onDragStart}
        onDragMove={onDragMove}
        onDragEnd={onDragEnd}
        onDragCancel={onDragCancel}
      >
        {children}
        <DragOverlay dropAnimation={null} className={styles.overlay}>
          {chip !== null ? <DragChip {...chip} /> : null}
        </DragOverlay>
        <DropIndicator runtime={runtime} />
      </DndContext>
    </DndRuntimeContext>
  );
}
