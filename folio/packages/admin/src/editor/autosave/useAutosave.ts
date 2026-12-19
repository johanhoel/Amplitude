// The editor screen's autosave (PLAN 12.10): starts the controller for the open post, writes the local copy at
// once when the page is hidden or closed, and asks before leaving while changes are not on the server.
import { useEffect } from 'react';
import type { Editor } from '../store/editor';
import { hasUnsavedChanges, startAutosave, type AutosaveOptions } from './autosave';

export function useAutosave(editor: Editor, opts: AutosaveOptions): void {
  const { userId, storage, send, enabled, now } = opts;
  useEffect(() => {
    const controller = startAutosave(editor, {
      userId,
      ...(storage !== undefined ? { storage } : {}),
      ...(send !== undefined ? { send } : {}),
      ...(enabled !== undefined ? { enabled } : {}),
      ...(now !== undefined ? { now } : {}),
    });
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (!hasUnsavedChanges(editor.doc.getState())) return;
      controller.writeLocal();
      event.preventDefault();
      // Older browsers show the prompt only when returnValue is set.
      event.returnValue = '';
    };
    const onHide = () => controller.writeLocal();
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') controller.writeLocal();
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    window.addEventListener('pagehide', onHide);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('beforeunload', onBeforeUnload);
      window.removeEventListener('pagehide', onHide);
      document.removeEventListener('visibilitychange', onVisibility);
      // Leaving the editor inside the admin: what is not on the server stays in the local copy.
      controller.writeLocal();
      controller.stop();
    };
  }, [editor, userId, storage, send, enabled, now]);
}
