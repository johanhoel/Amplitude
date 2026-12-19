// The state of the one DndContext (PLAN 12.7) that is not in the UI store: the drop area and row elements, the
// rect cache (measured on drag start and again after a scroll or a resize), what is being dragged, the keyboard
// path's slots, and the file drag from the desktop. EditorDnd makes one; the hooks and the indicator read it.
import { languageDir } from '@folio/shared/lang';
import { createContext, useContext } from 'react';
import { createStore, type StoreApi } from 'zustand/vanilla';
import type { Slot } from '../store/actions';
import type { Editor } from '../store/editor';
import { NO_PICK, inListEdgeZone, type CollisionRuntime, type SlotPick } from './collision';
import type { UploadFile } from './files';
import type { Surface } from './ids';
import { containerAxis, type Dragged, type Point, type Rect, type SlotEnv } from './slots';

export interface KeyboardDrag {
  slots: Slot[];
  at: number;
  surface: Surface;
}

/** What the drop indicator draws besides the dnd-kit drag: a file drag from the desktop, and the scroll tick. */
export interface IndicatorView {
  /** Goes up after every scroll or resize while something is dragged, so the indicator measures again. */
  tick: number;
  /** The slot of a file drag over the canvas. */
  file: SlotPick | null;
  /** The pointer is over a container that refuses the dragged blocks: the cursor shows not-allowed. */
  refused: boolean;
}

export interface DndRuntime extends CollisionRuntime {
  editor: Editor;
  upload: UploadFile;
  /** The surface the drag started on, then the one the pointer is over. */
  surface: Surface;
  /** The block whose handle or row started the drag; focus goes back to its handle after a keyboard drag. */
  grabbed: string | null;
  keyboard: KeyboardDrag | null;
  /** The last pick of a pointer drag. */
  lastPick: { pick: SlotPick; surface: Surface };
  /** Where the dragged element was when the drag started (the keyboard path moves the chip from there). */
  activeRect: Rect | null;
  view: StoreApi<IndicatorView>;
  setDropNode(surface: Surface, containerId: string, element: HTMLElement | null): void;
  setRowNode(blockId: string, element: HTMLElement | null): void;
  /** A block's box on a surface: its root element on the canvas, its row item in the list view. */
  blockRect(surface: Surface, blockId: string): Rect | undefined;
  /** The containers on a surface whose drop areas hold the point. */
  containersAt(surface: Surface, point: Point): string[];
  /** Forgets every measured rect; the next read measures again. */
  invalidate(): void;
  begin(dragged: Dragged, surface: Surface, grabbed: string | null): void;
  /** Starts the keyboard path over these slots, at `at` (the blocks' own place). */
  startKeyboard(slots: Slot[], at: number, surface: Surface): void;
  /** Moves the keyboard path one slot up or down; the new slot, or null at either end. */
  stepKeyboard(direction: -1 | 1): Slot | null;
  /** Keeps the latest pick of a pointer drag and the surface it is on. */
  setPick(pick: SlotPick, surface: Surface): void;
  setActiveRect(rect: Rect | null): void;
  /**
   * Starts the timer that opens a collapsed list view row the pointer rests on (`id`), or keeps it when the row
   * is the same; another row or null stops it.
   */
  watchHover(id: string | null, delay: number, open: (id: string) => void): void;
  end(): void;
}

function toRect(r: DOMRect): Rect {
  return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
}

export function createDndRuntime(editor: Editor, upload: UploadFile): DndRuntime {
  const drops: Record<Surface, Map<string, HTMLElement>> = { canvas: new Map(), list: new Map() };
  const rows = new Map<string, HTMLElement>();
  const cache = new Map<string, Rect | null>();
  let hover: { id: string; timer: ReturnType<typeof setTimeout> } | null = null;
  const stopHover = () => {
    if (hover !== null) clearTimeout(hover.timer);
    hover = null;
  };

  const measure = (key: string, element: HTMLElement | undefined): Rect | undefined => {
    if (element === undefined || !element.isConnected) return undefined;
    const known = cache.get(key);
    if (known !== undefined) return known ?? undefined;
    const rect = toRect(element.getBoundingClientRect());
    // A collapsed row or a hidden block has no box to drop next to.
    const usable = rect.right > rect.left || rect.bottom > rect.top ? rect : null;
    cache.set(key, usable);
    return usable ?? undefined;
  };

  const runtime: DndRuntime = {
    editor,
    upload,
    surface: 'canvas',
    grabbed: null,
    dragged: null,
    keyboard: null,
    keyboardPick: null,
    lastPick: { pick: NO_PICK, surface: 'canvas' },
    activeRect: null,
    view: createStore<IndicatorView>()(() => ({ tick: 0, file: null, refused: false })),

    setDropNode(surface, containerId, element) {
      if (element === null) {
        if (drops[surface].has(containerId)) drops[surface].delete(containerId);
      } else {
        drops[surface].set(containerId, element);
      }
      cache.delete(`drop:${surface}:${containerId}`);
    },

    setRowNode(blockId, element) {
      if (element === null) rows.delete(blockId);
      else rows.set(blockId, element);
      cache.delete(`list:${blockId}`);
    },

    blockRect(surface, blockId) {
      const element = surface === 'canvas' ? editor.elements.get(blockId) : rows.get(blockId);
      return measure(`${surface}:${blockId}`, element);
    },

    dropRect(surface, containerId) {
      return measure(`drop:${surface}:${containerId}`, drops[surface].get(containerId));
    },

    containersAt(surface, point) {
      const out: string[] = [];
      for (const containerId of drops[surface].keys()) {
        const r = runtime.dropRect(surface, containerId);
        if (r !== undefined && point.x >= r.left && point.x <= r.right && point.y >= r.top && point.y <= r.bottom) {
          out.push(containerId);
        }
      }
      return out;
    },

    env(surface): SlotEnv {
      const state = editor.doc.getState();
      const rect = (id: string) => runtime.blockRect(surface, id);
      if (surface === 'list') {
        // The list view follows the admin's direction, not the content's.
        const rtl = typeof document !== 'undefined' && document.documentElement.dir === 'rtl';
        return {
          state,
          registry: editor.registry,
          rect,
          orientation: () => 'vertical',
          inEdge: (id, point) => inListEdgeZone(point, rect(id), rtl),
        };
      }
      return {
        state,
        registry: editor.registry,
        rect,
        orientation: (containerId) => containerAxis({ state, registry: editor.registry }, containerId),
        rtl: languageDir(state.lang) === 'rtl',
      };
    },

    invalidate() {
      cache.clear();
      runtime.view.setState((v) => ({ tick: v.tick + 1 }));
    },

    begin(dragged, surface, grabbed) {
      cache.clear();
      runtime.dragged = dragged;
      runtime.surface = surface;
      runtime.grabbed = grabbed;
      runtime.lastPick = { pick: NO_PICK, surface };
    },

    startKeyboard(slots, at, surface) {
      runtime.keyboard = { slots, at, surface };
      const slot = slots[at];
      runtime.keyboardPick = slot === undefined ? null : { pick: { containerId: slot.parentId, slot, refusal: null, hovered: null }, surface };
    },

    stepKeyboard(direction) {
      const kb = runtime.keyboard;
      if (kb === null) return null;
      const slot = kb.slots[kb.at + direction];
      if (slot === undefined) return null;
      kb.at += direction;
      runtime.keyboardPick = { pick: { containerId: slot.parentId, slot, refusal: null, hovered: null }, surface: kb.surface };
      return slot;
    },

    setPick(pick, surface) {
      runtime.lastPick = { pick, surface };
      runtime.surface = surface;
      const refused = pick.slot === null && pick.refusal !== null;
      if (runtime.view.getState().refused !== refused) runtime.view.setState({ refused });
    },

    setActiveRect(rect) {
      runtime.activeRect = rect;
    },

    watchHover(id, delay, open) {
      if (hover?.id === id) return;
      stopHover();
      if (id === null) return;
      hover = {
        id,
        timer: setTimeout(() => {
          hover = null;
          open(id);
        }, delay),
      };
    },

    end() {
      stopHover();
      runtime.dragged = null;
      runtime.keyboard = null;
      runtime.keyboardPick = null;
      runtime.grabbed = null;
      runtime.activeRect = null;
      runtime.lastPick = { pick: NO_PICK, surface: 'canvas' };
      runtime.view.setState({ refused: false });
      cache.clear();
    },
  };
  return runtime;
}

export const DndRuntimeContext = createContext<DndRuntime | null>(null);

/** The runtime of the surrounding EditorDnd, or null outside one (the slots then do nothing). */
export function useDndRuntime(): DndRuntime | null {
  return useContext(DndRuntimeContext);
}
