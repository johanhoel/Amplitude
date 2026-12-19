// Undo and redo from the keyboard (PLAN 12.3): Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z and Ctrl/Cmd+Y. Inside the canvas the
// canvas handles them (TipTap's keymap does in a live text field, the title field in the title). On the editor
// screen they also work while focus is on the page body or the canvas background, which is where focus is after
// a click on the empty canvas. A dialog, the document panel's inputs and every other text field keep the keys.
import { useEffect } from 'react';
import type { Editor } from '../store/editor';

/** Which history step a key press asks for, or null. */
export function undoKeyOf(event: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'>): 'undo' | 'redo' | null {
  if (!(event.ctrlKey || event.metaKey) || event.altKey) return null;
  const key = event.key.toLowerCase();
  if (key === 'z') return event.shiftKey ? 'redo' : 'undo';
  if (key === 'y' && !event.shiftKey) return 'redo';
  return null;
}

/** True for an element that edits text itself: its own Ctrl+Z undoes its own typing. */
export function isTextField(element: Element): boolean {
  if (element instanceof HTMLElement && element.isContentEditable) return true;
  if (element instanceof HTMLTextAreaElement || element instanceof HTMLSelectElement) return true;
  if (element instanceof HTMLInputElement) return !['button', 'checkbox', 'radio', 'submit', 'reset', 'range', 'color', 'file'].includes(element.type);
  return false;
}

/** A dialog is open: its own controls have the keys, even when focus slipped to the body. */
function dialogOpen(doc: Document): boolean {
  return doc.querySelector('[role="dialog"], [role="alertdialog"], dialog[open]') !== null;
}

/**
 * True when a key press with this target belongs to the editor's history although no editor element handled it:
 * focus on the page body, or on the canvas scroller and canvas background rather than on a control or field.
 */
export function isEditorBackground(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  const doc = target.ownerDocument;
  if (dialogOpen(doc)) return false;
  if (target === doc.body || target === doc.documentElement) return true;
  if (target.closest('[role="dialog"], [role="alertdialog"], dialog') !== null || isTextField(target)) return false;
  const scroller = target.closest('[data-fo-canvas-scroller]');
  if (scroller === null) return false;
  // The scroller itself, the canvas around the blocks, or the content area between them.
  return target === scroller || target.matches('[data-fo-canvas], [data-fo-canvas] > .fo-content');
}

/**
 * Handles Ctrl/Cmd+Z and Ctrl/Cmd+Shift+Z (or Y) that reach the document from the page body or the canvas
 * background while the editor screen is open. Key presses an editor element handled first are left alone.
 */
export function useDocumentUndoKeys(editor: Editor): void {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      const which = undoKeyOf(event);
      if (which === null || !isEditorBackground(event.target)) return;
      event.preventDefault();
      if (which === 'undo') editor.undo();
      else editor.redo();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [editor]);
}
