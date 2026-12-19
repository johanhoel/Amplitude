// The editor's UI state (PLAN 12.3): selection, hover, the field being typed in, device, panels and the drag.
// None of it is in the history: undo selects the blocks its patches touched, through select().
import type { BlockType } from '@folio/shared/schema';
import { immer } from 'zustand/middleware/immer';
import { createStore, type StoreApi } from 'zustand/vanilla';

export type Selection =
  | { kind: 'none' }
  | { kind: 'blocks'; ids: string[]; anchor: string }
  | { kind: 'text'; id: string; attr: string };

/** A drag in progress (PLAN 12.7). The dnd module sets it; the canvas and list view read it. */
export interface DragState {
  source:
    | { kind: 'blocks'; ids: string[] }
    | { kind: 'library'; type: BlockType }
    | { kind: 'pattern'; id: string; synced: boolean }
    | { kind: 'media'; mediaId: number };
  /** null: no valid drop here. */
  slot: { parentId: string | 'root'; index: number } | null;
  overContainer: string | null;
  surface: 'canvas' | 'list';
}

export type Device = 'desktop' | 'tablet' | 'mobile';

/**
 * Where the caret goes when a field's live editor mounts or is asked again. `offset` counts text characters,
 * hard breaks and tokens across the field's text blocks in order; `fromEnd` counts back from the end of the
 * last one; `x` with `edge` is a point on the field's first or last line (arrow keys keep the column).
 */
export type CaretTarget =
  | 'start'
  | 'end'
  | { offset: number }
  | { fromEnd: number }
  | { x: number; edge: 'top' | 'bottom' }
  | { x: number; y: number };

export interface CaretRequest {
  id: string;
  attr: string;
  target: CaretTarget;
  /** Goes up with every request, so asking twice for the same place is seen twice. */
  seq: number;
}

/** A short message the editor shows and announces: a refused insert or move, pasted images to upload. */
export interface EditorNotice {
  id: number;
  /** i18n key of the message. */
  key: string;
  vars?: Record<string, string | number>;
  /** Variables whose values are i18n keys, translated before they go into the message (block titles). */
  keyVars?: Record<string, string>;
  level: 'info' | 'error';
}

export interface UiState {
  selection: Selection;
  hovered: string | null;
  editingText: { id: string; attr: string } | null;
  device: Device;
  panels: { inserter: boolean; listView: boolean; inspector: boolean };
  inspectorTab: 'block' | 'document';
  collapsed: Record<string, boolean>;
  drag: DragState | null;
  /** The caret position the live text editor applies next (12.4). */
  caret: CaretRequest | null;
  /** A block whose root should take focus (keyboard selection, Escape from text). */
  focusRequest: { id: string; seq: number } | null;
  /** The page's add-block button should take focus (an undo removed the last block focus could go to). */
  appenderFocusRequest: number | null;
  notices: EditorNotice[];
}

export interface UiActions {
  /** Selects blocks (siblings; the caller narrows a cross-parent selection). Ends text editing. */
  selectBlocks(ids: string[], opts?: { anchor?: string; focus?: boolean }): void;
  clearSelection(): void;
  /** Mounts the live editor in a rich text field, with the caret at `target` (default the end). */
  startTextEditing(id: string, attr: string, target?: CaretTarget): void;
  /** Leaves text editing; `selectBlock` (default true) selects and focuses the block that was being edited. */
  stopTextEditing(opts?: { selectBlock?: boolean }): void;
  /** Asks the live editor of a field to move its caret, mounting it when needed. */
  requestCaret(id: string, attr: string, target: CaretTarget): void;
  /** Clears the caret request once the live editor has applied it. */
  takeCaret(seq: number): void;
  focusBlock(id: string): void;
  takeFocusRequest(seq: number): void;
  /** Moves focus to the add-block button at the end of the page. */
  focusAppender(): void;
  takeAppenderFocusRequest(seq: number): void;
  setHovered(id: string | null): void;
  setDevice(device: Device): void;
  setPanel(panel: keyof UiState['panels'], open: boolean): void;
  togglePanel(panel: keyof UiState['panels']): void;
  setInspectorTab(tab: UiState['inspectorTab']): void;
  setCollapsed(id: string, collapsed: boolean): void;
  toggleCollapsed(id: string): void;
  setDrag(drag: DragState | null): void;
  pushNotice(notice: Omit<EditorNotice, 'id'>): number;
  dismissNotice(id: number): void;
  /** Drops every reference to blocks that no longer exist (after a remove, an undo or a load). */
  forgetMissing(exists: (id: string) => boolean): void;
}

export type UiStore = UiState & UiActions;

export function initialUiState(): UiState {
  return {
    selection: { kind: 'none' },
    hovered: null,
    editingText: null,
    device: 'desktop',
    panels: { inserter: false, listView: false, inspector: true },
    inspectorTab: 'block',
    collapsed: {},
    drag: null,
    caret: null,
    focusRequest: null,
    appenderFocusRequest: null,
    notices: [],
  };
}

let seqCounter = 0;
const nextSeq = () => ++seqCounter;
let noticeCounter = 0;

/** At most this many notices wait at once; older ones go first. */
const MAX_NOTICES = 3;

export function createUiStore(): StoreApi<UiStore> {
  return createStore<UiStore>()(
    immer((set, get) => ({
      ...initialUiState(),

      selectBlocks(ids, opts = {}) {
        set((s) => {
          if (ids.length === 0) {
            s.selection = { kind: 'none' };
          } else {
            const anchor = opts.anchor !== undefined && ids.includes(opts.anchor) ? opts.anchor : (ids[0] as string);
            s.selection = { kind: 'blocks', ids: [...ids], anchor };
            if (opts.focus) s.focusRequest = { id: anchor, seq: nextSeq() };
          }
          s.editingText = null;
          s.caret = null;
        });
      },

      clearSelection() {
        set((s) => {
          s.selection = { kind: 'none' };
          s.editingText = null;
          s.caret = null;
        });
      },

      startTextEditing(id, attr, target = 'end') {
        set((s) => {
          s.selection = { kind: 'text', id, attr };
          s.editingText = { id, attr };
          s.caret = { id, attr, target, seq: nextSeq() };
        });
      },

      stopTextEditing(opts = {}) {
        const editing = get().editingText;
        set((s) => {
          s.editingText = null;
          s.caret = null;
          if (editing && opts.selectBlock !== false) {
            s.selection = { kind: 'blocks', ids: [editing.id], anchor: editing.id };
            s.focusRequest = { id: editing.id, seq: nextSeq() };
          } else if (s.selection.kind === 'text') {
            s.selection = { kind: 'none' };
          }
        });
      },

      requestCaret(id, attr, target) {
        set((s) => {
          s.selection = { kind: 'text', id, attr };
          s.editingText = { id, attr };
          s.caret = { id, attr, target, seq: nextSeq() };
        });
      },

      takeCaret(seq) {
        if (get().caret?.seq !== seq) return;
        set((s) => {
          s.caret = null;
        });
      },

      focusBlock(id) {
        set((s) => {
          s.focusRequest = { id, seq: nextSeq() };
        });
      },

      takeFocusRequest(seq) {
        if (get().focusRequest?.seq !== seq) return;
        set((s) => {
          s.focusRequest = null;
        });
      },

      focusAppender() {
        set((s) => {
          s.appenderFocusRequest = nextSeq();
        });
      },

      takeAppenderFocusRequest(seq) {
        if (get().appenderFocusRequest !== seq) return;
        set((s) => {
          s.appenderFocusRequest = null;
        });
      },

      setHovered(id) {
        if (get().hovered === id) return;
        set((s) => {
          s.hovered = id;
        });
      },

      setDevice(device) {
        set((s) => {
          s.device = device;
        });
      },

      setPanel(panel, open) {
        set((s) => {
          s.panels[panel] = open;
        });
      },

      togglePanel(panel) {
        set((s) => {
          s.panels[panel] = !s.panels[panel];
        });
      },

      setInspectorTab(tab) {
        set((s) => {
          s.inspectorTab = tab;
        });
      },

      setCollapsed(id, collapsed) {
        set((s) => {
          if (collapsed) s.collapsed[id] = true;
          else delete s.collapsed[id];
        });
      },

      toggleCollapsed(id) {
        get().setCollapsed(id, !get().collapsed[id]);
      },

      setDrag(drag) {
        set((s) => {
          s.drag = drag;
        });
      },

      pushNotice(notice) {
        const id = ++noticeCounter;
        set((s) => {
          s.notices.push({ ...notice, id });
          while (s.notices.length > MAX_NOTICES) s.notices.shift();
        });
        return id;
      },

      dismissNotice(id) {
        set((s) => {
          s.notices = s.notices.filter((n) => n.id !== id);
        });
      },

      forgetMissing(exists) {
        const s0 = get();
        const selIds = s0.selection.kind === 'blocks' ? s0.selection.ids : s0.selection.kind === 'text' ? [s0.selection.id] : [];
        const stale =
          selIds.some((id) => !exists(id)) ||
          (s0.hovered !== null && !exists(s0.hovered)) ||
          (s0.editingText !== null && !exists(s0.editingText.id)) ||
          (s0.caret !== null && !exists(s0.caret.id)) ||
          Object.keys(s0.collapsed).some((id) => !exists(id));
        if (!stale) return;
        set((s) => {
          if (s.selection.kind === 'blocks') {
            const ids = s.selection.ids.filter(exists);
            s.selection =
              ids.length === 0
                ? { kind: 'none' }
                : { kind: 'blocks', ids, anchor: ids.includes(s.selection.anchor) ? s.selection.anchor : (ids[0] as string) };
          } else if (s.selection.kind === 'text' && !exists(s.selection.id)) {
            s.selection = { kind: 'none' };
          }
          if (s.hovered !== null && !exists(s.hovered)) s.hovered = null;
          if (s.editingText !== null && !exists(s.editingText.id)) s.editingText = null;
          if (s.caret !== null && !exists(s.caret.id)) s.caret = null;
          for (const id of Object.keys(s.collapsed)) if (!exists(id)) delete s.collapsed[id];
        });
      },
    })),
  );
}
