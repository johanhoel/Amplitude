// The one live TipTap editor of a Folio editor (PLAN 12.4), for the block toolbar's format buttons (12.8): which
// field it edits, the TipTap instance, and whether its link popover is open.
import type { Editor as TiptapEditor } from '@tiptap/react';
import { useStore } from 'zustand';
import { createStore, type StoreApi } from 'zustand/vanilla';
import { useEditor } from '../store/context';
import type { Editor } from '../store/editor';

export interface LiveState {
  /** The TipTap editor of the field being typed in, or null. */
  tiptap: TiptapEditor | null;
  id: string | null;
  attr: string | null;
  /** The link popover of the live field is open (Ctrl/Cmd+K or the toolbar's link button). */
  linkOpen: boolean;
}

/**
 * Transaction meta for content a command inserts (a paste, a link, a token): the change becomes an undo step of its
 * own instead of joining the typing around it (12.11). Mark changes and pastes ProseMirror handles are told apart by
 * their steps and its `uiEvent` meta.
 */
export const OWN_UNDO_STEP = 'folioOwnUndoStep';

const stores = new WeakMap<Editor, StoreApi<LiveState>>();

export function liveStore(editor: Editor): StoreApi<LiveState> {
  let store = stores.get(editor);
  if (store === undefined) {
    store = createStore<LiveState>()(() => ({ tiptap: null, id: null, attr: null, linkOpen: false }));
    stores.set(editor, store);
  }
  return store;
}

/** A slice of the live editor state. */
export function useLive<T>(selector: (s: LiveState) => T): T {
  return useStore(liveStore(useEditor()), selector);
}

/** The TipTap editor of the field being typed in, for toolbar buttons (`chain().toggleBold()`), or null. */
export function useLiveTiptap(): TiptapEditor | null {
  return useLive((s) => s.tiptap);
}

/** Opens the link popover of the live field. False when no field is being edited or it does not allow links. */
export function openLinkPopover(editor: Editor): boolean {
  const store = liveStore(editor);
  const tiptap = store.getState().tiptap;
  if (tiptap === null || tiptap.isDestroyed || tiptap.schema.marks['link'] === undefined) return false;
  store.setState({ linkOpen: true });
  return true;
}

export function closeLinkPopover(editor: Editor): void {
  liveStore(editor).setState({ linkOpen: false });
}
