// The canvas (PLAN 12.1, 12.4): the document's blocks inside a `.fo-content` wrapper that loads blocks.css,
// theme.css and the theme's content.css, so what you see is the site's markup. Not an iframe: dnd-kit, focus and
// TipTap share one document. The device buttons resize `.fo-content`; container queries do the rest. It keeps the
// theme's light colors in the dark admin (13.17): `data-scheme="light"` gives it the light admin tokens.
import { languageDir } from '@folio/shared/lang';
import { useEffect, useMemo, useState, type DragEvent, type KeyboardEvent, type PointerEvent } from 'react';
import { useStore } from 'zustand';
import { useShallow } from 'zustand/react/shallow';
import { useT } from '../../app/i18n';
import type { EditContext } from '../api';
import { useEditor } from '../store/context';
import { useDocState, useUiState } from '../store/selectors';
import { ChromeLayerContext, DEFAULT_SLOTS, EditContextContext, ShellSlotsContext, type ShellSlots } from './BlockShell';
import styles from './Canvas.module.css';
import { BlockList } from './InnerBlocks';
import { Notices } from './Notices';
import { isTextField, undoKeyOf } from './undo-keys';

export interface CanvasProps {
  className?: string;
  /** The dnd, toolbar and inserter modules plug in here (BlockShell ShellSlots). */
  slots?: Partial<ShellSlots>;
  /**
   * Files dragged from the desktop (12.7): the canvas takes dragover and drop in the capture phase, so
   * ProseMirror never receives a file, and hands them to the media module.
   */
  onFilesDragOver?(event: DragEvent<HTMLElement>): void;
  onFilesDrop?(event: DragEvent<HTMLElement>): void;
}

function hasFiles(event: DragEvent<HTMLElement>): boolean {
  return Array.from(event.dataTransfer?.types ?? []).includes('Files');
}

export function Canvas({ className, slots, onFilesDragOver, onFilesDrop }: CanvasProps) {
  const editor = useEditor();
  const t = useT();
  const device = useUiState((s) => s.device);
  const dragging = useUiState((s) => s.drag !== null);
  const { lang, postId, postType } = useDocState(useShallow((s) => ({ lang: s.lang, postId: s.postId, postType: s.postType })));
  const { tokens, context, styles: stylesheets } = useStore(
    editor.env,
    useShallow((s) => ({ tokens: s.tokens, context: s.context, styles: s.styles })),
  );
  const [content, setContent] = useState<HTMLElement | null>(null);
  const [layer, setLayer] = useState<HTMLElement | null>(null);

  const mergedSlots = useMemo<ShellSlots>(() => ({ ...DEFAULT_SLOTS, ...slots }), [slots]);
  const ctx = useMemo<EditContext>(
    () => ({ lang, postId, postType, tokens, editor: context, can: editor.can, t }),
    [lang, postId, postType, tokens, context, editor, t],
  );

  // Drag start ends text editing (12.7): the live editor gives way to static markup.
  useEffect(() => {
    if (dragging && editor.ui.getState().editingText !== null) editor.ui.getState().stopTextEditing({ selectBlock: false });
  }, [dragging, editor]);

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    const target = event.target as Element;
    // React bubbles events from a portal through the canvas: a press in a dialog a block opened (the media
    // picker) is not a press on the empty canvas.
    if (!event.currentTarget.contains(target)) return;
    if (target.closest('[data-block-id], [data-fo-chrome], button, a, input, textarea, select')) return;
    editor.ui.getState().clearSelection();
  };

  // Undo and redo while focus is in the canvas but not in a text field (TipTap has its own keys). Keys from a
  // dialog a block opened reach this handler through the React tree; the dialog keeps them.
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.defaultPrevented || !event.currentTarget.contains(event.target as Node)) return;
    const which = undoKeyOf(event);
    if (which === null || isTextField(event.target as Element)) return;
    event.preventDefault();
    if (which === 'undo') editor.undo();
    else editor.redo();
  };

  const classes = [styles.canvas, dragging ? styles.noSelect : '', className].filter(Boolean).join(' ');
  return (
    <ShellSlotsContext value={mergedSlots}>
      <EditContextContext value={ctx}>
        <ChromeLayerContext value={layer}>
          <div
            className={classes}
            data-fo-canvas=""
            data-scheme="light"
            onPointerDown={onPointerDown}
            onKeyDown={onKeyDown}
            onDragOverCapture={(event) => {
              if (!hasFiles(event)) return;
              event.preventDefault();
              onFilesDragOver?.(event);
            }}
            onDropCapture={(event) => {
              if (!hasFiles(event)) return;
              event.preventDefault();
              event.stopPropagation();
              onFilesDrop?.(event);
            }}
          >
            {stylesheets.map((href) => (
              <link key={href} rel="stylesheet" href={href} precedence="folio-content" />
            ))}
            <div
              ref={setContent}
              className={`fo-content ${styles.content}`}
              data-device={device}
              lang={lang}
              // The content runs in its own direction, as on the site (8.4), whatever the admin language; the drop
              // slots of a row follow the same direction (dnd/runtime.ts).
              dir={languageDir(lang)}
              role="region"
              aria-label={t('editor.canvas.label')}
              onClickCapture={(event) => {
                // Links in the content are text to edit here, never a way off the editor.
                if ((event.target as Element).closest('a[href]')) event.preventDefault();
              }}
            >
              <BlockList parentId="root" dropElement={content} alwaysAppend />
            </div>
            <div ref={setLayer} className={styles.chromeLayer} />
            <Notices />
          </div>
        </ChromeLayerContext>
      </EditContextContext>
    </ShellSlotsContext>
  );
}
