// Files from the desktop (PLAN 12.7): native HTML5 drags, not dnd-kit. Canvas takes dragover and drop in the
// capture phase (so ProseMirror never gets the file) and hands them here: the same pickSlot and drop indicator as
// a dnd-kit drag, then one insertBlocks of media blocks (one history step), each uploading its file and taking
// its mediaId when the upload ends. Files dropped on the empty placeholder of a media block that can show them
// fill that block instead.
import { useCallback, useMemo, useRef, type DragEvent } from 'react';
import { useT } from '../../app/i18n';
import { useAnnounce } from '../../ui/LiveRegion';
import { useEditor } from '../store/context';
import { cancelMessage, dropMessage, refusedMessage, type AnnounceContext } from './announcements';
import { pickSlot, type SlotPick } from './collision';
import { fileTypesOf, mediaBlock, mediaDropTargetAt, setBlockUpload, setFileOverPlaceholder } from './files';
import { useDndRuntime } from './runtime';
import type { Dragged } from './slots';

/** A file drag that sends no dragover for this long has left the canvas. */
const LEAVE_MS = 200;

export interface FileDropHandlers {
  onFilesDragOver(event: DragEvent<HTMLElement>): void;
  onFilesDrop(event: DragEvent<HTMLElement>): void;
}

/** Canvas `onFilesDragOver` and `onFilesDrop`. Inside EditorDnd; outside one, files are not taken. */
export function useFileDrop(): FileDropHandlers {
  const editor = useEditor();
  const runtime = useDndRuntime();
  const t = useT();
  const announce = useAnnounce();
  const leaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastKey = useRef('');

  const pickFor = useCallback(
    (event: DragEvent<HTMLElement>, types: readonly string[]): { pick: SlotPick; dragged: Dragged } | null => {
      if (runtime === null) return null;
      const blocks = (types.length > 0 ? types : ['']).map((type) => mediaBlock(editor.registry, null, type));
      const dragged: Dragged = { kind: 'insert', blocks };
      const pointer = { x: event.clientX, y: event.clientY };
      // The page can scroll or reflow between two dragover events, so every one measures again.
      runtime.invalidate();
      return { pick: pickSlot(runtime.containersAt('canvas', pointer), pointer, dragged, runtime.env('canvas')), dragged };
    },
    [editor, runtime],
  );

  const clear = useCallback(() => {
    if (leaveTimer.current !== null) clearTimeout(leaveTimer.current);
    leaveTimer.current = null;
    lastKey.current = '';
    setFileOverPlaceholder(null);
    runtime?.view.setState({ file: null, refused: false });
  }, [runtime]);

  const onFilesDragOver = useCallback(
    (event: DragEvent<HTMLElement>) => {
      const types = fileTypesOf(event.dataTransfer);
      const placeholder = runtime === null ? null : mediaDropTargetAt(event.target, types);
      if (runtime !== null && placeholder !== null) {
        if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
        runtime.view.setState({ file: null, refused: false });
        setFileOverPlaceholder(placeholder.blockId);
        lastKey.current = `placeholder:${placeholder.blockId}`;
        if (leaveTimer.current !== null) clearTimeout(leaveTimer.current);
        leaveTimer.current = setTimeout(clear, LEAVE_MS);
        return;
      }
      setFileOverPlaceholder(null);
      const found = pickFor(event, types);
      if (runtime === null || found === null) return;
      const { pick, dragged } = found;
      if (event.dataTransfer) event.dataTransfer.dropEffect = pick.slot === null ? 'none' : 'copy';
      const refused = pick.slot === null && pick.refusal !== null;
      runtime.view.setState({ file: pick, refused });
      const key = `${pick.slot?.parentId ?? ''}:${pick.slot?.index ?? ''}:${pick.refusal ?? ''}`;
      if (key !== lastKey.current && refused && pick.containerId !== null) {
        const ctx: AnnounceContext = { state: editor.doc.getState(), registry: editor.registry, t };
        announce(refusedMessage(ctx, dragged, pick.containerId));
      }
      lastKey.current = key;
      if (leaveTimer.current !== null) clearTimeout(leaveTimer.current);
      leaveTimer.current = setTimeout(clear, LEAVE_MS);
    },
    [pickFor, runtime, editor, t, announce, clear],
  );

  const onFilesDrop = useCallback(
    (event: DragEvent<HTMLElement>) => {
      const files = Array.from(event.dataTransfer?.files ?? []);
      const placeholder = runtime === null ? null : mediaDropTargetAt(event.target, files.map((file) => file.type));
      if (placeholder !== null) {
        clear();
        editor.ui.getState().selectBlocks([placeholder.blockId]);
        placeholder.target.take(files);
        return;
      }
      const found = pickFor(event, files.map((file) => file.type));
      clear();
      if (runtime === null || found === null || files.length === 0) return;
      const { pick, dragged } = found;
      const ctx: AnnounceContext = { state: editor.doc.getState(), registry: editor.registry, t };
      if (pick.slot === null) {
        announce(cancelMessage(ctx, dragged));
        return;
      }
      const message = dropMessage(ctx, dragged, pick.slot);
      const blocks = dragged.kind === 'insert' ? [...dragged.blocks] : [];
      const result = editor.actions.insertBlocks(blocks, pick.slot);
      if (!result.ok) return;
      editor.ui.getState().selectBlocks(result.ids, { focus: true });
      announce(message);
      const attachTo = editor.doc.getState().postId;
      files.forEach((file, i) => {
        const blockId = result.ids[i];
        if (blockId === undefined) return;
        setBlockUpload(blockId, { fileName: file.name, state: 'uploading' });
        runtime
          .upload(file, { attachTo })
          .then((media) => {
            setBlockUpload(blockId, null);
            editor.actions.updateAttrs(blockId, { mediaId: media.id });
          })
          .catch(() => {
            setBlockUpload(blockId, { fileName: file.name, state: 'failed' });
            // i18n-keys: editor.files.upload_failed
            editor.ui.getState().pushNotice({ key: 'editor.files.upload_failed', vars: { name: file.name }, level: 'error' });
          });
      });
    },
    [pickFor, clear, runtime, editor, t, announce],
  );

  return useMemo(() => ({ onFilesDragOver, onFilesDrop }), [onFilesDragOver, onFilesDrop]);
}
