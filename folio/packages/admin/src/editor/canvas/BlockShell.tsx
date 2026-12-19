// The editor chrome around each block (PLAN 12.4): BlockShell adds no element to the block's own markup. It hands
// the Edit `shellProps` (data-block-id, tabIndex, focus, key and pointer handlers, ref, the selected and hovered
// classes) for its root, and draws the hover chrome (drag handle, add after) and the toolbar anchor in a portal.
// The dnd module plugs its draggable and droppables in through ShellSlots; without it the slots do nothing. The
// draggable lives in BlockDragSource, a component of its own, so the block does not render with it during a drag.
import type { DraggableAttributes, DraggableSyntheticListeners } from '@dnd-kit/core';
import { autoUpdate, offset, shift, useFloating } from '@floating-ui/react-dom';
import { GripVertical, Plus } from 'lucide-react';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ComponentType,
  type FocusEvent,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { useT } from '../../app/i18n';
import type { EditContext, ShellProps } from '../api';
import { createBlock, mainTextAttr, type Slot } from '../store/actions';
import { useEditor } from '../store/context';
import type { Editor } from '../store/editor';
import {
  getChildren,
  getIndex,
  narrowToSiblings,
  neighborInOrder,
  selectedIds,
  useDocState,
  useIsHovered,
  useIsSelected,
  useUiState,
} from '../store/selectors';
import styles from './Canvas.module.css';

/** What the dnd module's useDraggable gives one block (12.7). The handle is its activator. */
export interface BlockDragBinding {
  setNodeRef(element: HTMLElement | null): void;
  setActivatorNodeRef(element: HTMLElement | null): void;
  listeners: DraggableSyntheticListeners;
  attributes: DraggableAttributes | Record<string, never>;
}

/** What the dnd module's useDroppable gives one container (`ctr:<id>`, 12.7). */
export interface ContainerDropBinding {
  setNodeRef(element: HTMLElement | null): void;
}

export interface BlockToolbarSlotProps {
  blockId: string;
  /** The block's root element, to anchor the floating toolbar to. */
  anchor: HTMLElement;
  /** The block's one drag handle: the toolbar shows it while the block is selected (12.7). */
  handle: ReactNode;
}

export interface QuickInserterSlotProps {
  at: Slot;
  /** The + button that opened it. */
  anchor: HTMLElement | null;
  /** Closes the popover; focus goes back to the + button. */
  onClose(): void;
}

/**
 * Where the other editor modules plug into the canvas. The hooks are called once per block or container on
 * every render, so each must be the same function for the life of the canvas. They run in BlockDragSource and
 * ContainerDrop, small components that render again whenever dnd-kit's context changes: what they return should
 * keep its identity across those renders, or the block's handle renders with them.
 */
export interface ShellSlots {
  useBlockDrag(blockId: string): BlockDragBinding;
  useContainerDrop(containerId: string): ContainerDropBinding;
  /** The block toolbar (12.8); without it the selected block shows the hover chrome. */
  BlockToolbar?: ComponentType<BlockToolbarSlotProps>;
  /** The quick inserter popover (12.8); without it the + button adds the default block. */
  QuickInserter?: ComponentType<QuickInserterSlotProps>;
}

const NO_DRAG: BlockDragBinding = Object.freeze({
  setNodeRef: () => undefined,
  setActivatorNodeRef: () => undefined,
  listeners: undefined,
  attributes: {},
});
const NO_DROP: ContainerDropBinding = Object.freeze({ setNodeRef: () => undefined });

export const DEFAULT_SLOTS: ShellSlots = {
  useBlockDrag: () => NO_DRAG,
  useContainerDrop: () => NO_DROP,
};

export const ShellSlotsContext = createContext<ShellSlots>(DEFAULT_SLOTS);

export function useShellSlots(): ShellSlots {
  return useContext(ShellSlotsContext);
}

/** The block's drag binding, for its handle. BlockDragSource provides it. */
const BlockDragContext = createContext<BlockDragBinding>(NO_DRAG);

/** The block an edit module renders, and its root element once mounted. RichText and InnerBlocks read it. */
export const BlockContext = createContext<{ id: string; element: HTMLElement | null } | null>(null);

/** The EditContext every edit module gets; the canvas provides one for all blocks. */
export const EditContextContext = createContext<EditContext | null>(null);

/** The element the chrome portals go into (inside the canvas scroller, so they scroll with the blocks). */
export const ChromeLayerContext = createContext<HTMLElement | null>(null);

/** The block type's title key, or the type itself for an unknown block. */
export function blockTitleKey(editor: Editor, type: string | undefined): string {
  if (type === undefined) return '';
  return editor.registry.get(type)?.title ?? type;
}

/** The type of block the + button adds to a parent: its only allowed child, else a paragraph. */
export function defaultChildType(editor: Editor, parentId: string): string | null {
  const s = editor.doc.getState();
  const parentType = parentId === 'root' ? 'root' : s.byId[parentId]?.type;
  if (parentType === undefined) return null;
  const allowed = parentType === 'root' ? undefined : editor.registry.get(parentType)?.container?.allowedChildren;
  if (allowed !== undefined && allowed.length === 1) return allowed[0] as string;
  return 'core/paragraph';
}

/** Inserts the default block at a slot and starts typing in it (or selects it when it has no text). */
export function insertDefaultBlock(editor: Editor, at: Slot): string | null {
  const type = defaultChildType(editor, at.parentId);
  if (type === null) return null;
  const block = createBlock(editor.registry, type);
  const r = editor.actions.insertBlocks([block], at);
  if (!r.ok) return null;
  const id = r.ids[0] as string;
  const attr = mainTextAttr(editor.registry.get(type));
  if (attr !== null) editor.ui.getState().startTextEditing(id, attr, 'start');
  else editor.ui.getState().selectBlocks([id], { focus: true });
  return id;
}

function isMod(event: { ctrlKey: boolean; metaKey: boolean }): boolean {
  return event.ctrlKey || event.metaKey;
}

/** True when the event comes from this block's own element, not from a block nested in it or from chrome. */
function ownEvent(event: { target: EventTarget; currentTarget: EventTarget }): boolean {
  const target = event.target as Element | null;
  return typeof target?.closest === 'function' && target.closest('[data-block-id]') === event.currentTarget;
}

/**
 * The keys of a selected block (12.4 keymap, 12.7): Enter types in it, arrows move the selection, Shift+arrows
 * extend it, Ctrl+Shift+arrows move the block, Backspace or Delete remove it, Escape selects the parent, and the
 * block shortcuts duplicate, insert before or after, and remove. Exported for the list view and the toolbar.
 */
export function handleBlockKey(editor: Editor, id: string, event: KeyboardEvent | globalThis.KeyboardEvent): boolean {
  const ui = editor.ui.getState();
  const s = editor.doc.getState();
  const block = s.byId[id];
  if (block === undefined) return false;
  const ids = narrowToSiblings(s, ui.selection.kind === 'blocks' && ui.selection.ids.includes(id) ? ui.selection.ids : [id]);
  const parent = s.parentOf[id] ?? 'root';
  const key = event.key;
  const first = ids[0] as string;
  const last = ids[ids.length - 1] as string;

  if (isMod(event) && event.shiftKey && (key === 'D' || key === 'd')) {
    const r = editor.actions.duplicateBlocks(ids);
    if (r.ok) ui.selectBlocks(r.ids, { focus: true });
    return true;
  }
  if (isMod(event) && event.altKey && (event.code === 'KeyT' || event.code === 'KeyY')) {
    const index = event.code === 'KeyT' ? getIndex(s, first) : getIndex(s, last) + 1;
    insertDefaultBlock(editor, { parentId: parent, index });
    return true;
  }
  if (event.shiftKey && event.altKey && event.code === 'KeyZ') {
    removeAndSelectNeighbor(editor, ids);
    return true;
  }
  if (isMod(event) && event.shiftKey && (key === 'ArrowUp' || key === 'ArrowDown')) {
    const kids = getChildren(s, parent);
    const index = key === 'ArrowUp' ? kids.indexOf(first) - 1 : kids.indexOf(last) + 2;
    if (index >= 0 && index <= kids.length) {
      const r = editor.actions.moveBlocks(ids, { parentId: parent, index });
      if (r.ok) ui.selectBlocks(r.ids, { anchor: id, focus: true });
    }
    return true;
  }
  if (isMod(event) && (key === 'a' || key === 'A')) {
    ui.selectBlocks([...getChildren(s, 'root')], { focus: true });
    return true;
  }
  if (event.ctrlKey || event.metaKey || event.altKey) return false;

  switch (key) {
    case 'Enter': {
      const attr = mainTextAttr(editor.registry.get(block.type));
      if (attr !== null) ui.startTextEditing(id, attr, 'end');
      else insertDefaultBlock(editor, { parentId: parent, index: getIndex(s, last) + 1 });
      return true;
    }
    case 'Backspace':
    case 'Delete':
      removeAndSelectNeighbor(editor, ids);
      return true;
    case 'Escape':
      if (parent !== 'root') ui.selectBlocks([parent], { focus: true });
      else ui.clearSelection();
      return true;
    case 'ArrowUp':
    case 'ArrowDown': {
      const dir = key === 'ArrowUp' ? -1 : 1;
      if (event.shiftKey) {
        const kids = getChildren(s, parent);
        const edge = dir === -1 ? first : last;
        const next = kids[kids.indexOf(edge) + dir];
        if (next !== undefined) {
          const anchor = ui.selection.kind === 'blocks' ? ui.selection.anchor : id;
          const a = kids.indexOf(anchor);
          const b = kids.indexOf(next);
          ui.selectBlocks(kids.slice(Math.min(a, b), Math.max(a, b) + 1), { anchor });
          editor.ui.getState().focusBlock(next);
        }
        return true;
      }
      const next = neighborInOrder(s, dir === -1 ? first : last, dir);
      if (next !== null) ui.selectBlocks([next], { focus: true });
      return true;
    }
    default:
      return false;
  }
}

/** Removes blocks and selects the block before them, else the one after, else their parent. */
export function removeAndSelectNeighbor(editor: Editor, ids: string[]): void {
  const s = editor.doc.getState();
  const first = ids[0];
  if (first === undefined) return;
  const parent = s.parentOf[first] ?? 'root';
  const kids = getChildren(s, parent);
  const before = kids[kids.indexOf(first) - 1];
  const after = kids.slice(kids.indexOf(ids[ids.length - 1] as string) + 1)[0];
  const r = editor.actions.removeBlocks(ids);
  if (!r.ok) return;
  const next = before ?? after ?? (parent === 'root' ? undefined : parent);
  if (next !== undefined) editor.ui.getState().selectBlocks([next], { focus: true });
  else editor.ui.getState().clearSelection();
}

/**
 * The one block Tab reaches: the selection's anchor, else the first top-level block. The selectors give each block
 * a yes or no, so a new selection renders the blocks whose answer changes, not every block on the page.
 */
function useIsTabStop(id: string): boolean {
  const isFirstRoot = useDocState((s) => s.children.root?.[0] === id);
  return useUiState((s) => {
    const anchor = s.selection.kind === 'blocks' ? s.selection.anchor : s.selection.kind === 'text' ? s.selection.id : null;
    return anchor === id || (anchor === null && isFirstRoot);
  });
}

export interface BlockShellState {
  shellProps: ShellProps;
  element: HTMLElement | null;
  isSelected: boolean;
  isHovered: boolean;
}

/** True while the block is one of the blocks being dragged: it fades in place (12.7). */
function useIsDragged(id: string): boolean {
  return useUiState((s) => s.drag !== null && s.drag.source.kind === 'blocks' && s.drag.source.ids.includes(id));
}

/** The shell of one block: its shellProps and root element. */
export function useBlockShell(id: string, type: string | undefined): BlockShellState {
  const editor = useEditor();
  const t = useT();
  const isSelected = useIsSelected(id);
  const isHovered = useIsHovered(id);
  const isDragged = useIsDragged(id);
  const tabStop = useIsTabStop(id);
  const hasError = useDocState((s) => s.serverErrors.some((e) => e.blockId === id));
  const focusSeq = useUiState((s) => (s.focusRequest?.id === id ? s.focusRequest.seq : null));
  const caretSeq = useUiState((s) => (s.caret?.id === id ? s.caret.seq : null));
  const [element, setElement] = useState<HTMLElement | null>(null);

  const ref = useCallback(
    (el: HTMLElement | null) => {
      if (el !== null) editor.elements.set(id, el);
      else editor.elements.delete(id);
      setElement(el);
    },
    [editor, id],
  );

  useEffect(() => {
    // When a field's live editor gives way to static markup the root element is replaced; the request waits
    // for the new element instead of focusing the detached one.
    if (focusSeq === null || element === null || !element.isConnected) return;
    const active = document.activeElement;
    if (active === null || !element.contains(active) || active === document.body) element.focus();
    element.scrollIntoView?.({ block: 'nearest' });
    editor.ui.getState().takeFocusRequest(focusSeq);
  }, [focusSeq, element, editor]);

  useEffect(() => {
    // A caret request for a field this block does not show (an inserted image has no caption until it has a
    // picture) would leave focus on the page body: the block is selected and takes focus instead. The fields
    // register in layout effects, which have all run by now.
    if (caretSeq === null || element === null || !element.isConnected) return;
    const ui = editor.ui.getState();
    if (ui.caret === null || ui.caret.seq !== caretSeq || editor.fields.has(`${id}:${ui.caret.attr}`)) return;
    ui.selectBlocks([id], { focus: true });
  }, [caretSeq, element, editor, id]);

  const onFocus = useCallback(
    (event: FocusEvent<HTMLElement>) => {
      if (event.target !== event.currentTarget) return;
      const ui = editor.ui.getState();
      if (ui.editingText?.id === id) return;
      if (!selectedIds(ui.selection).includes(id)) ui.selectBlocks([id]);
    },
    [editor, id],
  );

  const onKeyDown = useCallback(
    (event: KeyboardEvent<HTMLElement>) => {
      if (event.defaultPrevented || !ownEvent(event)) return;
      if (editor.ui.getState().editingText?.id === id) return;
      if (handleBlockKey(editor, id, event)) {
        event.preventDefault();
        event.stopPropagation();
      }
    },
    [editor, id],
  );

  const onPointerDown = useCallback(
    (event: PointerEvent<HTMLElement>) => {
      if (event.button !== 0 || !ownEvent(event)) return;
      const ui = editor.ui.getState();
      if (ui.editingText?.id === id) return;
      const s = editor.doc.getState();
      if (event.shiftKey && ui.selection.kind !== 'none') {
        const anchor = ui.selection.kind === 'blocks' ? ui.selection.anchor : ui.selection.id;
        const sameParent = s.parentOf[anchor] === s.parentOf[id];
        if (sameParent) {
          const kids = getChildren(s, s.parentOf[id] ?? 'root');
          const a = kids.indexOf(anchor);
          const b = kids.indexOf(id);
          ui.selectBlocks(kids.slice(Math.min(a, b), Math.max(a, b) + 1), { anchor });
          event.preventDefault();
          return;
        }
      }
      if (ui.selection.kind !== 'blocks' || ui.selection.ids.length !== 1 || ui.selection.ids[0] !== id) ui.selectBlocks([id]);
    },
    [editor, id],
  );

  const onPointerEnter = useCallback(() => editor.ui.getState().setHovered(id), [editor, id]);
  const onPointerLeave = useCallback(
    (event: PointerEvent<HTMLElement>) => {
      const related = event.relatedTarget as Element | null;
      if (typeof related?.closest === 'function' && related.closest(`[data-fo-chrome="${id}"]`)) return;
      const ui = editor.ui.getState();
      if (ui.hovered !== id) return;
      const parent = editor.doc.getState().parentOf[id];
      ui.setHovered(parent === undefined || parent === 'root' ? null : parent);
    },
    [editor, id],
  );

  const className = [
    styles.block,
    isSelected ? styles.selected : '',
    isHovered ? styles.hovered : '',
    isDragged ? styles.dragging : '',
    hasError ? styles.error : '',
  ]
    .filter(Boolean)
    .join(' ');
  const label = t('editor.block.label', { block: t(blockTitleKey(editor, type)) });

  const shellProps = useMemo<ShellProps>(
    () => ({
      'data-block-id': id,
      role: 'document',
      'aria-label': label,
      tabIndex: tabStop ? 0 : -1,
      className,
      ...(hasError ? { 'data-invalid': 'true' as const } : {}),
      ref,
      onFocus,
      onKeyDown,
      onPointerDown,
      onPointerEnter,
      onPointerLeave,
    }),
    [id, label, tabStop, className, hasError, ref, onFocus, onKeyDown, onPointerDown, onPointerEnter, onPointerLeave],
  );

  return { shellProps, element, isSelected, isHovered };
}

/**
 * The block's one draggable (`blk:<id>`, 12.7) on its root element. dnd-kit's context changes several times as a
 * drag starts and ends, and the dragged block's transform changes on every pointer move; each change renders every
 * useDraggable again. Here that is this small component: its children (the block's chrome) keep their props and
 * the binding keeps its identity, so on a 250-block page a drag start renders 250 of these, not 250 blocks.
 */
export function BlockDragSource({ id, element, children }: { id: string; element: HTMLElement | null; children: ReactNode }) {
  const drag = useShellSlots().useBlockDrag(id);
  const { setNodeRef } = drag;
  useEffect(() => {
    setNodeRef(element);
  }, [setNodeRef, element]);
  return <BlockDragContext value={drag}>{children}</BlockDragContext>;
}

/** The six-dot handle: the drag activator, and a button that selects the block. */
export function DragHandle({ blockId, title }: { blockId: string; title: string }) {
  const editor = useEditor();
  const t = useT();
  const drag = useContext(BlockDragContext);
  const { attributes, listeners } = drag;
  const setActivator = useCallback((el: HTMLElement | null) => drag.setActivatorNodeRef(el), [drag]);
  return (
    <button
      type="button"
      ref={setActivator}
      {...attributes}
      {...listeners}
      className={styles.handle}
      aria-label={t('editor.block.drag', { block: title })}
      title={t('editor.block.drag', { block: title })}
      data-fo-handle={blockId}
      onClick={() => editor.ui.getState().selectBlocks([blockId], { focus: true })}
    >
      <GripVertical size={16} aria-hidden="true" focusable="false" />
    </button>
  );
}

/**
 * The chrome of the hovered or selected block, in the canvas chrome layer: the block toolbar slot when selected,
 * else a small bar with the drag handle and "Add block after".
 */
export function BlockChrome({ id, shell, type }: { id: string; shell: BlockShellState; type: string | undefined }) {
  const editor = useEditor();
  const t = useT();
  const slots = useShellSlots();
  const layer = useContext(ChromeLayerContext);
  const dragging = useUiState((s) => s.drag !== null);
  const editingHere = useUiState((s) => s.editingText?.id === id);
  const { element, isSelected, isHovered } = shell;
  const Toolbar = slots.BlockToolbar;
  // The toolbar stays while typing (its format buttons act on the text); the small hover bar does not.
  const showToolbar = isSelected && Toolbar !== undefined;
  const visible = element !== null && layer !== null && !dragging && (showToolbar || isHovered || (isSelected && !editingHere));
  const { refs, floatingStyles } = useFloating({
    elements: { reference: visible ? element : null },
    placement: 'left-start',
    strategy: 'absolute',
    middleware: [offset(0), shift({ padding: 4 })],
    whileElementsMounted: autoUpdate,
  });
  const setFloating = useCallback((el: HTMLElement | null) => refs.setFloating(el), [refs]);
  if (!visible || element === null || layer === null) return null;
  const title = t(blockTitleKey(editor, type));
  const handle = <DragHandle blockId={id} title={title} />;
  if (showToolbar) {
    return createPortal(
      <div data-fo-chrome={id}>
        <Toolbar blockId={id} anchor={element} handle={handle} />
      </div>,
      layer,
    );
  }
  const addAfter = () => {
    const s = editor.doc.getState();
    insertDefaultBlock(editor, { parentId: s.parentOf[id] ?? 'root', index: getIndex(s, id) + 1 });
  };
  return createPortal(
    <div
      ref={setFloating}
      // floating-ui positions the chrome with inline styles; the admin CSP allows style attributes (14.6).
      style={floatingStyles}
      className={styles.chrome}
      data-fo-chrome={id}
      onPointerEnter={() => editor.ui.getState().setHovered(id)}
      onPointerLeave={(event) => {
        const related = event.relatedTarget as Node | null;
        if (related !== null && element.contains(related)) return;
        if (editor.ui.getState().hovered === id) editor.ui.getState().setHovered(null);
      }}
    >
      {handle}
      <button type="button" className={styles.chromeButton} aria-label={t('editor.block.add_after')} title={t('editor.block.add_after')} onClick={addAfter}>
        <Plus size={16} aria-hidden="true" focusable="false" />
      </button>
    </div>,
    layer,
  );
}
