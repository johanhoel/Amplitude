// Reading the editor state (PLAN 12.3). Pure functions over DocState for actions, dnd and panels, and hooks that
// subscribe to one small slice, so typing in one paragraph re-renders that paragraph only.
import type { BlockDef } from '@folio/shared/registry';
import type { Block, BlockId, FolioDoc } from '@folio/shared/schema';
import { useStore } from 'zustand';
import { useShallow } from 'zustand/react/shallow';
import { useEditor } from './context';
import type { DocState } from './doc-store';
import type { HistoryCounts } from './history';
import type { Selection, UiStore } from './ui-store';

/** The same empty list every time, so a leaf's children never look changed. */
export const NO_CHILDREN: readonly string[] = Object.freeze([]);

type DocView = Pick<DocState, 'byId' | 'children' | 'parentOf'>;

export function getBlock(state: DocView, id: BlockId): Omit<Block, 'inner'> | undefined {
  return state.byId[id];
}

/** Child ids of a block, or of the document with 'root'; empty for a leaf or an unknown id. */
export function getChildren(state: DocView, id: BlockId | 'root'): readonly string[] {
  return state.children[id] ?? NO_CHILDREN;
}

/** True when the block can hold children (it has a children entry, even an empty one). */
export function isContainerBlock(state: DocView, id: BlockId | 'root'): boolean {
  return id === 'root' || state.children[id] !== undefined;
}

/** The parent id ('root' for top-level blocks), or undefined for an unknown id. */
export function getParent(state: DocView, id: BlockId): BlockId | 'root' | undefined {
  return state.parentOf[id];
}

/** Position among its siblings, -1 when unknown. */
export function getIndex(state: DocView, id: BlockId): number {
  const parent = state.parentOf[id];
  return parent === undefined ? -1 : getChildren(state, parent).indexOf(id);
}

/** Depth of a block: root children are 1. 'root' itself is 0. */
export function getDepth(state: DocView, id: BlockId | 'root'): number {
  let depth = 0;
  let current: string | undefined = id;
  while (current !== undefined && current !== 'root' && depth < 64) {
    depth += 1;
    current = state.parentOf[current];
  }
  return depth;
}

/** Levels below a block: 0 for a leaf or an empty container, 1 for a container of leaves. */
export function getSubtreeHeight(state: DocView, id: BlockId): number {
  const kids = getChildren(state, id);
  let height = 0;
  for (const kid of kids) height = Math.max(height, 1 + getSubtreeHeight(state, kid));
  return height;
}

/** The block and every block under it, in document order. */
export function getSubtreeIds(state: DocView, id: BlockId): string[] {
  const out: string[] = [];
  const stack = [id];
  while (stack.length > 0) {
    const current = stack.pop() as string;
    out.push(current);
    const kids = getChildren(state, current);
    for (let i = kids.length - 1; i >= 0; i--) stack.push(kids[i] as string);
  }
  return out;
}

/** True when `id` is `ancestor` or lies anywhere under it. */
export function isWithin(state: DocView, id: BlockId | 'root', ancestor: BlockId): boolean {
  let current: string | undefined = id;
  let guard = 0;
  while (current !== undefined && current !== 'root' && guard++ < 64) {
    if (current === ancestor) return true;
    current = state.parentOf[current];
  }
  return false;
}

/** The ids from the block up to its top-level ancestor. */
export function getAncestors(state: DocView, id: BlockId): string[] {
  const out: string[] = [];
  let current = state.parentOf[id];
  while (current !== undefined && current !== 'root' && out.length < 64) {
    out.push(current);
    current = state.parentOf[current];
  }
  return out;
}

export function blockCount(state: DocView): number {
  return Object.keys(state.byId).length;
}

/** One block with its children, rebuilt from the records. */
export function toBlock(state: DocView, id: BlockId): Block | undefined {
  const rec = state.byId[id];
  if (rec === undefined) return undefined;
  const kids = state.children[id];
  if (kids === undefined) return { ...rec };
  return { ...rec, inner: kids.map((k) => toBlock(state, k)).filter((b): b is Block => b !== undefined) };
}

const docCache = new WeakMap<object, { rev: number; children: object; doc: FolioDoc }>();

/** The FolioDoc for a save, memoized by the revision counter (12.3). */
export function toDoc(state: DocView & { rev?: number }): FolioDoc {
  const rev = state.rev ?? -1;
  const cached = docCache.get(state.byId);
  if (cached !== undefined && cached.rev === rev && cached.children === state.children) return cached.doc;
  const doc: FolioDoc = {
    v: 1,
    blocks: getChildren(state, 'root')
      .map((id) => toBlock(state, id))
      .filter((b): b is Block => b !== undefined),
  };
  docCache.set(state.byId, { rev, children: state.children, doc });
  return doc;
}

const orderCache = new WeakMap<object, string[]>();

/** Every block id in document order (depth first). */
export function documentOrder(state: DocView): string[] {
  const cached = orderCache.get(state.children);
  if (cached !== undefined) return cached;
  const out: string[] = [];
  for (const id of getChildren(state, 'root')) out.push(...getSubtreeIds(state, id));
  orderCache.set(state.children, out);
  return out;
}

export function previousSibling(state: DocView, id: BlockId): string | null {
  const parent = state.parentOf[id];
  if (parent === undefined) return null;
  const kids = getChildren(state, parent);
  const i = kids.indexOf(id);
  return i > 0 ? (kids[i - 1] as string) : null;
}

export function nextSibling(state: DocView, id: BlockId): string | null {
  const parent = state.parentOf[id];
  if (parent === undefined) return null;
  const kids = getChildren(state, parent);
  const i = kids.indexOf(id);
  return i >= 0 && i < kids.length - 1 ? (kids[i + 1] as string) : null;
}

/** The block before or after `id` in document order that `accept` takes, or null. */
export function neighborInOrder(
  state: DocView,
  id: BlockId,
  dir: -1 | 1,
  accept: (id: string) => boolean = () => true,
): string | null {
  const order = documentOrder(state);
  let i = order.indexOf(id);
  if (i === -1) return null;
  for (i += dir; i >= 0 && i < order.length; i += dir) {
    const candidate = order[i] as string;
    if (accept(candidate)) return candidate;
  }
  return null;
}

/**
 * A selection the actions accept: known ids, no block together with one of its descendants, all with one parent
 * (a cross-parent selection is narrowed to the siblings of the first block in document order), in document order.
 */
export function narrowToSiblings(state: DocView, ids: readonly string[]): string[] {
  const known = ids.filter((id) => state.byId[id] !== undefined);
  const outer = known.filter((id) => !getAncestors(state, id).some((a) => known.includes(a)));
  if (outer.length === 0) return [];
  const order = documentOrder(state);
  outer.sort((a, b) => order.indexOf(a) - order.indexOf(b));
  const parent = state.parentOf[outer[0] as string];
  const siblings = outer.filter((id) => state.parentOf[id] === parent);
  const kids = parent === undefined ? [] : getChildren(state, parent);
  return siblings.sort((a, b) => kids.indexOf(a) - kids.indexOf(b));
}

/** Ids a selection covers: the blocks, or the block whose text is being edited. */
export function selectedIds(selection: Selection): string[] {
  if (selection.kind === 'blocks') return selection.ids;
  if (selection.kind === 'text') return [selection.id];
  return [];
}

// Hooks ---------------------------------------------------------------------------------------------------------

/** A slice of the document state. */
export function useDocState<T>(selector: (state: DocState) => T): T {
  return useStore(useEditor().doc, selector);
}

/** A slice of the UI state (actions included). */
export function useUiState<T>(selector: (state: UiStore) => T): T {
  return useStore(useEditor().ui, selector);
}

/** The block record; a new object only when that block changes. */
export function useBlock(id: BlockId): Omit<Block, 'inner'> | undefined {
  return useStore(useEditor().doc, (s) => s.byId[id]);
}

/** Child ids of a block or 'root'; the same array until the children change. */
export function useChildren(id: BlockId | 'root'): readonly string[] {
  return useStore(useEditor().doc, (s) => s.children[id] ?? NO_CHILDREN);
}

export function useParentId(id: BlockId): BlockId | 'root' | undefined {
  return useStore(useEditor().doc, (s) => s.parentOf[id]);
}

/** The registered definition of a type, or undefined for an unknown (inactive plugin) type. */
export function useBlockDef(type: string | undefined): BlockDef | undefined {
  const editor = useEditor();
  return type === undefined ? undefined : editor.registry.get(type);
}

export function useIsSelected(id: BlockId): boolean {
  return useStore(useEditor().ui, (s) =>
    s.selection.kind === 'blocks' ? s.selection.ids.includes(id) : s.selection.kind === 'text' && s.selection.id === id,
  );
}

export function useIsHovered(id: BlockId): boolean {
  return useStore(useEditor().ui, (s) => s.hovered === id);
}

/** The attribute whose live editor is open in this block, or null. */
export function useEditingAttr(id: BlockId): string | null {
  return useStore(useEditor().ui, (s) => (s.editingText?.id === id ? s.editingText.attr : null));
}

export function useSelection(): Selection {
  return useStore(useEditor().ui, (s) => s.selection);
}

export function useSelectedIds(): string[] {
  return useStore(useEditor().ui, useShallow((s) => selectedIds(s.selection)));
}

/** Undo and redo counts, for the top bar buttons. */
export function useHistoryCounts(): HistoryCounts {
  return useStore(useEditor().history.counts);
}
