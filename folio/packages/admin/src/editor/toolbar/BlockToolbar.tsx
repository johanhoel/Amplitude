// The block toolbar (PLAN 12.8): floating above the selected block and sticky at the top of the canvas when the
// block is tall. Parent selector, the block's one drag handle, the type switcher, Move up and Move down, the
// edit module's own buttons, text alignment and the text formats the field allows, the alt text prompt, and the
// block menu. Every control is at least 24x24 CSS px (13.11). Its Tab stop is directly before the block
// (tab-order.ts); Alt+F10 also moves focus into it, and Escape goes back to the block. The canvas renders it
// through ShellSlots.BlockToolbar.
import { autoUpdate, limitShift, offset, shift, useFloating } from '@floating-ui/react-dom';
import {
  ArrowUpLeft,
  BetweenHorizontalEnd,
  BetweenHorizontalStart,
  ChevronDown,
  ChevronUp,
  Copy,
  CopyPlus,
  EllipsisVertical,
  FolderInput,
  Group,
  Trash2,
  TriangleAlert,
  Ungroup,
} from 'lucide-react';
import { useCallback, useContext, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { useT } from '../../app/i18n';
import { IconButton, MENU_SEPARATOR, MenuButton, Toolbar, ToolbarSeparator, focusToolbar, iconFor, useAnnounce, type MenuEntry } from '../../ui';
import { ChromeLayerContext, blockTitleKey, type BlockToolbarSlotProps } from '../canvas/BlockShell';
import { missingAltCount } from '../inspector/alt-text';
import { BlockPanelScope, useEditProps } from '../inspector/edit-props';
import { focusInspectorField } from '../inspector/focus';
import { liveStore } from '../rich-text/live';
import { useEditor } from '../store/context';
import type { Editor } from '../store/editor';
import { getChildren, useBlock, useDocState, useUiState } from '../store/selectors';
import {
  actedIds,
  canGroup,
  canMoveBy,
  canUngroup,
  copy,
  duplicate,
  group,
  insertNextTo,
  moveBy,
  remove,
  selectParent,
  transform,
  transformTargets,
  ungroup,
} from './block-actions';
import { FormatControls, TextAlignControl } from './FormatControls';
import { MoveToDialog } from './MoveToDialog';
import { stopBefore, toolbarTabRoute } from './tab-order';
import styles from './Toolbar.module.css';

/** The toolbar shows on the selection's anchor block only (one toolbar for a multi-selection). */
function useIsToolbarBlock(id: string): boolean {
  return useUiState((s) => (s.selection.kind === 'blocks' ? s.selection.anchor === id : s.selection.kind === 'text' && s.selection.id === id));
}

/** The blocks the toolbar acts on; the same array until the selection or the tree changes them. */
function useActedIds(id: string): string[] {
  const editor = useEditor();
  // Both subscriptions re-render the toolbar when the selection or the tree changes (the mover edges too).
  useUiState((s) => s.selection);
  useDocState((s) => s.children);
  const key = actedIds(editor, id).join(',');
  return useMemo(() => (key === '' ? [] : key.split(',')), [key]);
}

/** Moves focus back to the block, or to its text when the text is being edited. */
function focusBlockOrText(editor: Editor, id: string): void {
  const live = liveStore(editor).getState();
  if (live.id === id && live.tiptap !== null && !live.tiptap.isDestroyed) {
    live.tiptap.commands.focus();
    return;
  }
  editor.ui.getState().focusBlock(id);
}

export function BlockToolbar(props: BlockToolbarSlotProps) {
  const show = useIsToolbarBlock(props.blockId);
  if (!show) return null;
  return (
    <BlockPanelScope id={props.blockId}>
      <BlockToolbarView {...props} />
    </BlockPanelScope>
  );
}

function BlockToolbarView({ blockId, anchor, handle }: BlockToolbarSlotProps) {
  const editor = useEditor();
  const t = useT();
  const announce = useAnnounce();
  const block = useBlock(blockId);
  const parentId = useDocState((s) => s.parentOf[blockId]);
  const parentType = useDocState((s) => (parentId === undefined || parentId === 'root' ? undefined : s.byId[parentId]?.type));
  const ids = useActedIds(blockId);
  const editProps = useEditProps(blockId);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const layer = useContext(ChromeLayerContext);
  const [moveOpen, setMoveOpen] = useState(false);

  const { refs, floatingStyles } = useFloating({
    elements: { reference: anchor },
    placement: 'top-start',
    strategy: 'absolute',
    middleware: [offset(6), shift({ crossAxis: true, padding: 4, limiter: limitShift() })],
    whileElementsMounted: autoUpdate,
  });
  const setFloating = useCallback(
    (el: HTMLDivElement | null) => {
      rootRef.current = el;
      refs.setFloating(el);
    },
    [refs],
  );

  // Alt+F10 moves focus to the toolbar's first control (the usual editor shortcut), and Tab and Shift+Tab treat
  // the toolbar as the stop directly before the block (tab-order.ts), entering at the control used last. Key
  // presses that something else handled are left alone.
  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.defaultPrevented) return;
      const toolbar = rootRef.current?.querySelector('[role="toolbar"]') ?? null;
      if (event.altKey && event.key === 'F10') {
        if (focusToolbar(toolbar, 'first')) event.preventDefault();
        return;
      }
      if (event.key !== 'Tab' || event.altKey || event.ctrlKey || event.metaKey || toolbar === null) return;
      const target = event.target instanceof Element ? event.target : null;
      const block = editor.elements.get(blockId);
      if (target === null || block === undefined || !block.isConnected || editor.ui.getState().drag !== null) return;
      // Dialogs and menus keep Tab to themselves.
      if (target.closest('[role="dialog"], [role="alertdialog"], dialog, [role="menu"]') !== null) return;
      const route = toolbarTabRoute(target, event.shiftKey, block, toolbar, layer);
      if (route === 'toolbar') {
        if (focusToolbar(toolbar)) event.preventDefault();
      } else if (route === 'block') {
        event.preventDefault();
        focusBlockOrText(editor, blockId);
      } else if (route === 'before') {
        const before = stopBefore(block, layer);
        if (before === null) return;
        event.preventDefault();
        before.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [editor, blockId, layer]);

  if (block === undefined) return null;
  const def = editor.registry.get(block.type);
  const title = t(blockTitleKey(editor, block.type));
  const module = editor.modules[block.type];
  const ModuleToolbar = module?.Toolbar;
  const BlockIcon = iconFor(def?.icon);
  const targets = transformTargets(editor, ids);
  const many = ids.length > 1;
  const name = many ? t('editor.toolbar.blocks', { count: ids.length }) : title;

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'Escape' || event.defaultPrevented) return;
    if (!(rootRef.current?.contains(event.target as Node) ?? false)) return;
    event.preventDefault();
    focusBlockOrText(editor, blockId);
  };

  const announceMove = (dir: -1 | 1) => {
    const r = moveBy(editor, ids, dir);
    if (!r.ok) return;
    const s = editor.doc.getState();
    const kids = getChildren(s, s.parentOf[ids[0] as string] ?? 'root');
    announce(t('editor.toolbar.moved', { block: name, position: kids.indexOf(ids[0] as string) + 1, total: kids.length }));
  };

  const missingAlt = !many && missingAltCount(block) > 0;

  const menu: MenuEntry[] = [
    { id: 'duplicate', label: t('editor.toolbar.duplicate'), icon: CopyPlus, onSelect: () => duplicate(editor, ids) },
    { id: 'insert-before', label: t('editor.toolbar.insert_before'), icon: BetweenHorizontalStart, onSelect: () => insertNextTo(editor, ids, 'before') },
    { id: 'insert-after', label: t('editor.toolbar.insert_after'), icon: BetweenHorizontalEnd, onSelect: () => insertNextTo(editor, ids, 'after') },
    { id: 'move-to', label: t('editor.toolbar.move_to'), icon: FolderInput, onSelect: () => setMoveOpen(true) },
    MENU_SEPARATOR,
    {
      id: 'copy',
      label: t('editor.toolbar.copy'),
      icon: Copy,
      onSelect: () => {
        void copy(editor, ids).then((ok) => {
          announce(ok ? t('editor.toolbar.copied', { block: name }) : t('editor.toolbar.copy_failed'), ok ? 'polite' : 'assertive');
        });
      },
    },
  ];
  if (canGroup(editor)) menu.push({ id: 'group', label: t('editor.toolbar.group'), icon: Group, onSelect: () => group(editor, ids) });
  if (!many && canUngroup(editor, blockId)) {
    menu.push({ id: 'ungroup', label: t('editor.toolbar.ungroup'), icon: Ungroup, onSelect: () => ungroup(editor, blockId) });
  }
  menu.push(MENU_SEPARATOR, {
    id: 'remove',
    label: many ? t('editor.toolbar.remove_blocks', { count: ids.length }) : t('editor.toolbar.remove', { block: title }),
    icon: Trash2,
    danger: true,
    onSelect: () => remove(editor, ids),
  });

  const switchItems: MenuEntry[] = targets.map((to) => ({
    id: to,
    label: t(blockTitleKey(editor, to)),
    icon: iconFor(editor.registry.get(to)?.icon),
    onSelect: () => transform(editor, ids, to),
  }));

  return (
    <div
      ref={setFloating}
      // Position from floating-ui: the admin CSP allows style attributes for it (14.6).
      style={floatingStyles}
      className={styles.blockToolbar}
      data-fo-block-toolbar={blockId}
      onKeyDown={onKeyDown}
    >
      <Toolbar label={t('editor.toolbar.label', { block: name })} tabStop={false}>
        {parentId !== undefined && parentId !== 'root' ? (
          <IconButton
            icon={iconFor(editor.registry.get(parentType ?? '')?.icon) ?? ArrowUpLeft}
            label={t('editor.toolbar.select_parent', { block: t(blockTitleKey(editor, parentType)) })}
            onClick={() => selectParent(editor, blockId)}
          />
        ) : null}
        {handle}
        <MenuButton
          label={t('editor.toolbar.switch', { block: title })}
          icon={BlockIcon ?? ArrowUpLeft}
          iconOnly
          items={switchItems}
          disabled={switchItems.length === 0}
          className={styles.switcher}
        />
        <IconButton
          icon={ChevronUp}
          label={t('editor.toolbar.move_up')}
          disabled={!canMoveBy(editor, ids, -1)}
          onClick={() => announceMove(-1)}
        />
        <IconButton
          icon={ChevronDown}
          label={t('editor.toolbar.move_down')}
          disabled={!canMoveBy(editor, ids, 1)}
          onClick={() => announceMove(1)}
        />
        {!many && ModuleToolbar !== undefined && editProps !== null ? (
          <>
            <ToolbarSeparator />
            <ModuleToolbar {...editProps} />
          </>
        ) : null}
        {!many && def?.supports?.textAlign === true ? (
          <>
            <ToolbarSeparator />
            <TextAlignControl blockId={blockId} />
          </>
        ) : null}
        {!many ? <FormatControls blockId={blockId} /> : null}
        {missingAlt ? (
          <>
            <ToolbarSeparator />
            <button type="button" className={styles.altBadge} onClick={() => focusInspectorField(editor, blockId, 'alt')}>
              <TriangleAlert size={16} aria-hidden="true" focusable="false" />
              <span>{t('editor.toolbar.no_alt')}</span>
            </button>
          </>
        ) : null}
        <ToolbarSeparator />
        <MenuButton label={t('editor.toolbar.more', { block: name })} icon={EllipsisVertical} iconOnly items={menu} placement="bottom-end" />
      </Toolbar>
      {moveOpen ? (
        <MoveToDialog
          ids={ids}
          onClose={() => {
            setMoveOpen(false);
          }}
        />
      ) : null}
    </div>
  );
}
