// The list view (PLAN 12.8): the tree of blocks with icons and labels (the anchor, or the first 40 characters of
// text, or the block title), selection synced with the canvas, collapse per container, and drag through the one
// DndContext: rows are `row:<id>` draggables and containers `lst:<id>` droppables, so slots resolve against the
// rows (12.7). WAI-ARIA tree: one Tab stop, arrows move, Right and Left open and close, Enter selects the block
// in the page, Space lifts it for a keyboard move, F2 renames its anchor, Shift+F10 opens the row menu (Rename,
// Move up, Move down, Move to), Ctrl+Shift+Up and Down move it one place. Every control is 24x24 at least.
import { supportedStyleKeys } from '@folio/shared/registry';
import {
  Box,
  ChevronDown,
  ChevronRight,
  EllipsisVertical,
  FolderInput,
  MoveDown,
  MoveUp,
  Pencil,
  X,
  type LucideIcon,
} from 'lucide-react';
import {
  createContext,
  memo,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type FocusEvent,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
} from 'react';
import { useStore } from 'zustand';
import { createStore, type StoreApi } from 'zustand/vanilla';
import { useT } from '../../app/i18n';
import { IconButton, Menu, useAnnounce, type MenuEntry } from '../../ui';
import { iconFor } from '../../ui/icons';
import { useListDrop, useRowDrag, type RowDragBinding } from '../dnd/hooks';
import { moveByOne, moverIds, stepSlot } from '../dnd/move';
import { useEditor } from '../store/context';
import type { Editor } from '../store/editor';
import { getAncestors, useBlock, useBlockDef, useChildren, useDocState, useParentId, useUiState } from '../store/selectors';
import { MoveToDialog } from '../toolbar/MoveToDialog';
import { blockLabel } from './labels';
import styles from './ListView.module.css';
import { normalizeAnchor, rangeSelection, selectionAnchor, tabStop, toggledSelection, visibleRows } from './tree';

/** The list view's own state, outside React so a focus move re-renders two rows, not the whole tree. */
interface ListLocal {
  /** The row focused last. */
  active: string | null;
  focusInside: boolean;
  /** The row that takes Tab. */
  stop: string | null;
  renaming: string | null;
  menu: string | null;
}

interface ListContextValue {
  local: StoreApi<ListLocal>;
  openMoveTo(ids: string[]): void;
  focusRow(id: string): void;
}

const ListContext = createContext<ListContextValue | null>(null);

function useList(): ListContextValue {
  const value = useContext(ListContext);
  if (value === null) throw new Error('List view rows must be inside ListView.');
  return value;
}

const rowSelector = (id: string) => `[data-fo-row="${typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(id) : id}"]`;

/** True when the block type supports an anchor, so its row can be renamed. */
function canRename(editor: Editor, id: string): boolean {
  const type = editor.doc.getState().byId[id]?.type;
  return supportedStyleKeys(editor.registry.get(type ?? '')?.supports).includes('anchor');
}

export interface ListViewProps {
  /** Closes the panel. Default: the editor's listView panel flag. */
  onClose?(): void;
}

export function ListView({ onClose }: ListViewProps) {
  const editor = useEditor();
  const t = useT();
  const announce = useAnnounce();
  const headingId = useId();
  const helpId = useId();
  const [local] = useState(() =>
    createStore<ListLocal>()(() => ({ active: null, focusInside: false, stop: null, renaming: null, menu: null })),
  );
  const [moveIds, setMoveIds] = useState<string[] | null>(null);
  const tree = useRef<HTMLUListElement | null>(null);

  const children = useDocState((s) => s.children);
  const collapsed = useUiState((s) => s.collapsed);
  const anchor = useUiState((s) => selectionAnchor(s.selection));
  const active = useStore(local, (s) => s.active);
  const focusInside = useStore(local, (s) => s.focusInside);
  const rootIds = useChildren('root');

  const visible = useMemo(() => visibleRows({ children }, collapsed).map((r) => r.id), [children, collapsed]);
  const stop = tabStop(visible, active, anchor, focusInside);
  useLayoutEffect(() => {
    if (local.getState().stop !== stop) local.setState({ stop });
  }, [local, stop]);

  // A block selected in the canvas inside a collapsed container opens its ancestors, so its row shows.
  useEffect(() => {
    if (anchor === null) return;
    const ui = editor.ui.getState();
    for (const id of getAncestors(editor.doc.getState(), anchor)) if (ui.collapsed[id] === true) ui.setCollapsed(id, false);
  }, [editor, anchor]);

  const focusRow = useCallback((id: string) => {
    let tries = 10;
    const attempt = () => {
      const element = tree.current?.querySelector<HTMLElement>(rowSelector(id));
      if (element) element.focus();
      else if ((tries -= 1) > 0) requestAnimationFrame(attempt);
    };
    attempt();
  }, []);

  const rootDrop = useListDrop('root');
  const setTree = useCallback(
    (element: HTMLUListElement | null) => {
      tree.current = element;
      rootDrop(element);
    },
    [rootDrop],
  );

  const context = useMemo<ListContextValue>(() => ({ local, openMoveTo: setMoveIds, focusRow }), [local, focusRow]);

  const onKeyDown = (event: KeyboardEvent<HTMLUListElement>) => {
    if (event.defaultPrevented) return;
    const target = event.target as HTMLElement;
    if (target instanceof HTMLInputElement) return;
    const id = target.closest<HTMLElement>('[data-fo-row]')?.dataset['foRow'];
    if (id === undefined) return;
    const state = editor.doc.getState();
    const ui = editor.ui.getState();
    const rows = visibleRows(state, ui.collapsed);
    const at = rows.findIndex((r) => r.id === id);
    const row = rows[at];
    if (row === undefined) return;
    const go = (next: string | undefined) => {
      event.preventDefault();
      if (next !== undefined) focusRow(next);
    };
    const mod = event.ctrlKey || event.metaKey;
    const container = state.children[id] !== undefined;
    const hasKids = (state.children[id]?.length ?? 0) > 0;

    if (mod && event.shiftKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
      event.preventDefault();
      const r = moveByOne(editor, moverIds(editor, id), event.key === 'ArrowUp' ? -1 : 1, t, announce);
      if (r?.ok) focusRow(id);
      return;
    }
    if (mod || event.altKey) return;

    switch (event.key) {
      case 'ArrowDown':
      case 'ArrowUp': {
        const dir = event.key === 'ArrowUp' ? -1 : 1;
        if (event.shiftKey) {
          const kids = state.children[row.parentId] ?? [];
          const sibling = kids[kids.indexOf(id) + dir];
          if (sibling === undefined) {
            event.preventDefault();
            return;
          }
          const next = rangeSelection(state, ui.selection.kind === 'none' ? { kind: 'blocks', ids: [id], anchor: id } : ui.selection, sibling);
          ui.selectBlocks(next.ids, { anchor: next.anchor });
          go(sibling);
          return;
        }
        go(rows[at + dir]?.id);
        return;
      }
      case 'Home':
        go(rows[0]?.id);
        return;
      case 'End':
        go(rows[rows.length - 1]?.id);
        return;
      case 'ArrowRight':
        event.preventDefault();
        if (!container || !hasKids) return;
        if (ui.collapsed[id] === true) ui.setCollapsed(id, false);
        else go(state.children[id]?.[0]);
        return;
      case 'ArrowLeft':
        event.preventDefault();
        if (container && hasKids && ui.collapsed[id] !== true) ui.setCollapsed(id, true);
        else if (row.parentId !== 'root') go(row.parentId);
        return;
      case 'Enter':
        event.preventDefault();
        ui.selectBlocks([id], { anchor: id, focus: true });
        return;
      case 'F2':
        event.preventDefault();
        if (canRename(editor, id)) local.setState({ renaming: id });
        return;
      case 'ContextMenu':
        event.preventDefault();
        local.setState({ menu: id });
        return;
      case 'F10':
        if (event.shiftKey) {
          event.preventDefault();
          local.setState({ menu: id });
        }
        return;
      default:
        return;
    }
  };

  const onFocus = (event: FocusEvent<HTMLUListElement>) => {
    const target = event.target as HTMLElement;
    const id = target.dataset['foRow'];
    local.setState(id !== undefined ? { active: id, focusInside: true } : { focusInside: true });
  };

  const onBlur = (event: FocusEvent<HTMLUListElement>) => {
    const next = event.relatedTarget as Node | null;
    if (next === null || !event.currentTarget.contains(next)) local.setState({ focusInside: false });
  };

  const close = onClose ?? (() => editor.ui.getState().setPanel('listView', false));

  return (
    <ListContext value={context}>
      <section className={styles.panel} aria-labelledby={headingId}>
        <header className={styles.header}>
          <h2 id={headingId} className={styles.heading}>
            {t('editor.list_view.title')}
          </h2>
          <IconButton label={t('editor.list_view.close')} icon={X} onClick={close} />
        </header>
        <p id={helpId} className="fo-visually-hidden">
          {t('editor.list_view.help')}
        </p>
        {rootIds.length === 0 ? <p className={styles.emptyTree}>{t('editor.list_view.empty')}</p> : null}
        <ul
          ref={setTree}
          role="tree"
          aria-labelledby={headingId}
          aria-describedby={helpId}
          aria-multiselectable="true"
          className={styles.tree}
          hidden={rootIds.length === 0}
          onKeyDown={onKeyDown}
          onFocus={onFocus}
          onBlur={onBlur}
        >
          {rootIds.map((id) => (
            <ListRow key={id} id={id} level={1} />
          ))}
        </ul>
      </section>
      {moveIds !== null ? <MoveToDialog ids={moveIds} onClose={() => setMoveIds(null)} /> : null}
    </ListContext>
  );
}

const NO_ROW_DRAG: RowDragBinding = Object.freeze({
  setItemRef: () => undefined,
  setActivatorRef: () => undefined,
  listeners: undefined,
  describedBy: undefined,
  isDragging: false,
});

/** The row's drag binding; RowDragSource provides it. */
const RowDragContext = createContext<RowDragBinding>(NO_ROW_DRAG);

/**
 * The row's draggable (`row:<id>`, 12.7), in a component of its own. dnd-kit's context changes several times as a
 * drag starts and ends, and each change renders every useDraggable again. The row keeps its props and the binding
 * keeps its identity, so with 250 rows a drag start renders 250 of these, not 250 rows.
 */
function RowDragSource({ id, children }: { id: string; children: ReactNode }) {
  return <RowDragContext value={useRowDrag(id)}>{children}</RowDragContext>;
}

/** A row and, for an open container, the rows of its children. */
const ListRow = memo(function ListRow({ id, level }: { id: string; level: number }) {
  const container = useDocState((s) => s.children[id] !== undefined);
  return (
    <RowDragSource id={id}>
      {container ? <ContainerRow id={id} level={level} /> : <RowItem id={id} level={level} container={false} dropRef={null} />}
    </RowDragSource>
  );
});

/**
 * A container's row also registers the container's `lst:` droppable, on the same element as its row. It renders
 * again with dnd-kit's context; the memoized row below it does not.
 */
function ContainerRow({ id, level }: { id: string; level: number }) {
  const dropRef = useListDrop(id);
  return <RowItem id={id} level={level} container dropRef={dropRef} />;
}

const stopPointer = (event: PointerEvent) => event.stopPropagation();

function RowIcon({ icon: Icon }: { icon: LucideIcon }) {
  return <Icon className={styles.icon} size={16} aria-hidden="true" focusable="false" />;
}

const RowItem = memo(function RowItem({
  id,
  level,
  container,
  dropRef,
}: {
  id: string;
  level: number;
  container: boolean;
  dropRef: ((element: HTMLElement | null) => void) | null;
}) {
  const editor = useEditor();
  const t = useT();
  const announce = useAnnounce();
  const { local, openMoveTo, focusRow } = useList();
  const labelId = useId();
  const block = useBlock(id);
  const def = useBlockDef(block?.type);
  const parentId = useParentId(id) ?? 'root';
  const siblings = useChildren(parentId);
  const kids = useChildren(id);
  const collapsed = useUiState((s) => s.collapsed[id] === true);
  const selected = useUiState((s) =>
    s.selection.kind === 'blocks' ? s.selection.ids.includes(id) : s.selection.kind === 'text' && s.selection.id === id,
  );
  const isAnchor = useUiState((s) => selectionAnchor(s.selection) === id);
  const dropTarget = useUiState((s) => s.drag !== null && s.drag.surface === 'list' && s.drag.slot?.parentId === id);
  const isStop = useStore(local, (s) => s.stop === id);
  const renaming = useStore(local, (s) => s.renaming === id);
  const menuOpen = useStore(local, (s) => s.menu === id);
  const drag = useContext(RowDragContext);
  const groupId = useId();
  const line = useRef<HTMLDivElement | null>(null);
  const menuButton = useRef<HTMLButtonElement>(null);

  // The item (row and children) is what the drag moves and measures, and a container's drop area. The treeitem
  // is the row line alone: it takes focus and starts a keyboard drag.
  const { setItemRef, setActivatorRef } = drag;
  const setItem = useCallback(
    (element: HTMLLIElement | null) => {
      setItemRef(element);
      dropRef?.(element);
    },
    [setItemRef, dropRef],
  );
  const setLine = useCallback(
    (element: HTMLDivElement | null) => {
      line.current = element;
      setActivatorRef(element);
    },
    [setActivatorRef],
  );

  // A block selected in the canvas scrolls its row into view, unless the user is moving around the tree.
  useEffect(() => {
    if (isAnchor && !local.getState().focusInside) line.current?.scrollIntoView?.({ block: 'nearest' });
  }, [isAnchor, local]);

  if (block === undefined) return null;
  const rules = { state: editor.doc.getState(), registry: editor.registry };
  const label = blockLabel(rules, t, id);
  const expandable = container && kids.length > 0;
  const open = container && !collapsed;
  const renamable = supportedStyleKeys(def?.supports).includes('anchor');

  const select = (event: MouseEvent) => {
    const ui = editor.ui.getState();
    const state = editor.doc.getState();
    if (event.shiftKey) {
      const next = rangeSelection(state, ui.selection, id);
      ui.selectBlocks(next.ids, { anchor: next.anchor });
    } else if (event.ctrlKey || event.metaKey) {
      const next = toggledSelection(state, ui.selection, id);
      if (next === null) ui.clearSelection();
      else ui.selectBlocks(next.ids, { anchor: next.anchor });
    } else {
      ui.selectBlocks([id], { anchor: id });
    }
    editor.elements.get(id)?.scrollIntoView?.({ block: 'nearest' });
  };

  // Built only while the menu is open: the edges of Move up and Move down are read then.
  const menuItems = (): MenuEntry[] => {
    const ids = moverIds(editor, id);
    const moveOne = (direction: -1 | 1) => {
      if (moveByOne(editor, ids, direction, t, announce)?.ok) focusRow(id);
    };
    const items: MenuEntry[] = [
      { id: 'up', label: t('editor.list_view.move_up'), icon: MoveUp, disabled: stepSlot(editor, ids, -1) === null, onSelect: () => moveOne(-1) },
      { id: 'down', label: t('editor.list_view.move_down'), icon: MoveDown, disabled: stepSlot(editor, ids, 1) === null, onSelect: () => moveOne(1) },
      { id: 'move-to', label: t('editor.list_view.move_to'), icon: FolderInput, onSelect: () => openMoveTo(ids) },
    ];
    if (renamable) items.unshift({ id: 'rename', label: t('editor.list_view.rename'), icon: Pencil, onSelect: () => local.setState({ renaming: id }) });
    return items;
  };

  const className = [selected ? styles.selected : '', drag.isDragging ? styles.dragging : '', dropTarget ? styles.dropTarget : '']
    .filter(Boolean)
    .join(' ');
  const showGroup = open && kids.length > 0;

  // The WAI-ARIA navigation treeview pattern: the li is presentational, the row line is the treeitem and owns the
  // group of child rows next to it. A treeitem that held its children would have their labels in its visible text
  // but not in its name (WCAG 2.5.3, axe label-content-name-mismatch).
  return (
    <li ref={setItem} role="none" className={className || undefined} {...drag.listeners}>
      <div
        ref={setLine}
        role="treeitem"
        className={styles.row}
        tabIndex={isStop ? 0 : -1}
        aria-level={level}
        aria-posinset={siblings.indexOf(id) + 1}
        aria-setsize={siblings.length}
        aria-expanded={expandable ? open : undefined}
        aria-selected={selected}
        aria-labelledby={labelId}
        aria-describedby={drag.describedBy}
        aria-owns={showGroup ? groupId : undefined}
        data-fo-row={id}
        onClick={select}
      >
        {expandable ? (
          <span
            className={styles.toggle}
            aria-hidden="true"
            // i18n-keys: editor.list_view.collapse editor.list_view.expand
            title={t(open ? 'editor.list_view.collapse' : 'editor.list_view.expand')}
            onPointerDown={stopPointer}
            onClick={(event) => {
              event.stopPropagation();
              editor.ui.getState().toggleCollapsed(id);
            }}
          >
            {open ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
          </span>
        ) : (
          <span className={styles.toggleSpace} aria-hidden="true" />
        )}
        <RowIcon icon={iconFor(def?.icon) ?? Box} />
        {renaming ? (
          <RenameField id={id} label={label} onDone={() => focusRow(id)} />
        ) : (
          <span id={labelId} className={styles.label}>
            {label}
          </span>
        )}
        <IconButton
          ref={menuButton}
          className={styles.menuButton}
          label={t('editor.list_view.options', { block: label })}
          icon={EllipsisVertical}
          iconSize={16}
          tabIndex={-1}
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          onPointerDown={stopPointer}
          onClick={(event) => {
            event.stopPropagation();
            local.setState({ menu: menuOpen ? null : id });
          }}
        />
        <Menu
          open={menuOpen}
          onClose={() => local.setState({ menu: null })}
          anchor={menuButton}
          items={menuOpen ? menuItems() : []}
          label={t('editor.list_view.options', { block: label })}
        />
      </div>
      {container && open && kids.length === 0 ? (
        <div className={styles.emptyGroup} aria-hidden="true">
          {t('editor.list_view.empty_container')}
        </div>
      ) : null}
      {showGroup ? (
        <ul id={groupId} role="group" className={styles.group}>
          {kids.map((kid) => (
            <ListRow key={kid} id={kid} level={level + 1} />
          ))}
        </ul>
      ) : null}
    </li>
  );
});

/** F2 or the menu's Rename: edits the block's anchor in place. Enter or leaving the field saves, Escape does not. */
function RenameField({ id, label, onDone }: { id: string; label: string; onDone(): void }) {
  const editor = useEditor();
  const t = useT();
  const { local } = useList();
  const errorId = useId();
  const start = editor.doc.getState().byId[id]?.attrs['anchor'];
  const [draft, setDraft] = useState(typeof start === 'string' ? start : '');
  const [invalid, setInvalid] = useState(false);
  const done = useRef(false);

  const finish = (save: boolean) => {
    if (done.current) return;
    if (save) {
      const value = normalizeAnchor(draft);
      if (value === null) {
        setInvalid(true);
        return;
      }
      const result = editor.actions.updateAttrs(id, { anchor: value === '' ? undefined : value });
      if (!result.ok) {
        setInvalid(true);
        return;
      }
    }
    done.current = true;
    local.setState({ renaming: null });
    onDone();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    // The tree's keys and the drag's Space stay out of the field.
    event.stopPropagation();
    if (event.key === 'Enter') {
      event.preventDefault();
      finish(true);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      finish(false);
    }
  };

  return (
    <span className={styles.rename}>
      <input
        className={styles.renameInput}
        value={draft}
        aria-label={t('editor.list_view.rename_label', { block: label })}
        aria-invalid={invalid || undefined}
        aria-describedby={invalid ? errorId : undefined}
        spellCheck={false}
        autoComplete="off"
        // The field opens on a key press or a menu choice, so focus goes straight into it.
        autoFocus
        onChange={(event) => {
          setDraft(event.target.value);
          setInvalid(false);
        }}
        onKeyDown={onKeyDown}
        onPointerDown={stopPointer}
        onClick={(event) => event.stopPropagation()}
        onBlur={() => {
          if (normalizeAnchor(draft) === null) finish(false);
          else finish(true);
        }}
      />
      {invalid ? (
        <span id={errorId} className={styles.renameError} role="alert">
          {t('editor.list_view.anchor_invalid')}
        </span>
      ) : null}
    </span>
  );
}
