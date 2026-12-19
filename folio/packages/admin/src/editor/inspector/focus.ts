// Requests to show the inspector with one field focused: the alt text prompt of the block toolbar and the
// pre-publish list (PLAN 12.8, 12.9) open the image's inspector with its alt field focused.
import { useEffect } from 'react';
import { useStore } from 'zustand';
import { createStore, type StoreApi } from 'zustand/vanilla';
import { useEditor } from '../store/context';
import type { Editor } from '../store/editor';

export interface FieldFocusRequest {
  blockId: string;
  /** The attribute whose control takes focus ('alt'). */
  field: string;
  seq: number;
}

interface FocusState {
  request: FieldFocusRequest | null;
}

const stores = new WeakMap<Editor, StoreApi<FocusState>>();
let seq = 0;

export function inspectorFocusStore(editor: Editor): StoreApi<FocusState> {
  let store = stores.get(editor);
  if (store === undefined) {
    store = createStore<FocusState>()(() => ({ request: null }));
    stores.set(editor, store);
  }
  return store;
}

/** Selects the block, opens the inspector on its Block tab and asks the control of `field` to take focus. */
export function focusInspectorField(editor: Editor, blockId: string, field: string): void {
  const ui = editor.ui.getState();
  ui.selectBlocks([blockId]);
  ui.setPanel('inspector', true);
  ui.setInspectorTab('block');
  inspectorFocusStore(editor).setState({ request: { blockId, field, seq: ++seq } });
}

/** The pending request for one field of one block, or null. */
export function useFieldFocusRequest(blockId: string, field: string): FieldFocusRequest | null {
  return useStore(inspectorFocusStore(useEditor()), (s) =>
    s.request !== null && s.request.blockId === blockId && s.request.field === field ? s.request : null,
  );
}

/** Clears a request once its control has focus. */
export function takeFieldFocus(editor: Editor, request: FieldFocusRequest): void {
  const store = inspectorFocusStore(editor);
  if (store.getState().request?.seq === request.seq) store.setState({ request: null });
}

/** The id of the inspector control of one attribute of one block. */
export function inspectorFieldId(blockId: string, field: string): string {
  return `fo-inspector-${blockId}-${field}`;
}

/**
 * Moves focus to the control a request names once the inspector of `blockId` shows it. A request for a control
 * that is not there (the alt field of a decorative image) focuses the inspector's heading instead.
 */
export function useInspectorFocus(blockId: string | null, fallbackId: string): void {
  const editor = useEditor();
  const request = useStore(inspectorFocusStore(editor), (s) => (s.request !== null && s.request.blockId === blockId ? s.request : null));
  useEffect(() => {
    if (request === null) return;
    const frame = requestAnimationFrame(() => {
      const target = document.getElementById(inspectorFieldId(request.blockId, request.field)) ?? document.getElementById(fallbackId);
      target?.focus();
      target?.scrollIntoView?.({ block: 'nearest' });
      takeFieldFocus(editor, request);
    });
    return () => cancelAnimationFrame(frame);
  }, [request, editor, fallbackId]);
}
