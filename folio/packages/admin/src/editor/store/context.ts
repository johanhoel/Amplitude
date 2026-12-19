// The React context that carries one editor instance (store/editor.ts) to the canvas, panels and edit modules.
import { createContext, useContext } from 'react';
import type { Editor } from './editor';

export const EditorContext = createContext<Editor | null>(null);

/** The editor instance of the surrounding EditorProvider. */
export function useEditor(): Editor {
  const editor = useContext(EditorContext);
  if (editor === null) throw new Error('useEditor() needs an <EditorProvider> around it');
  return editor;
}
