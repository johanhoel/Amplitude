// Where the inserter puts blocks and what it offers there (PLAN 12.8). A click inserts after the selected blocks,
// or replaces the empty paragraph being typed in, or adds to the end of the document; the quick inserter and
// "Browse all" insert at the + button that opened them. Every insert is one undo step.
import type { Media } from '@folio/shared/hooks';
import type { BlockDef } from '@folio/shared/registry';
import type { Block } from '@folio/shared/schema';
import { createStore, type StoreApi } from 'zustand/vanilla';
import { mediaBlockWithAlt } from '../dnd/files';
import { createBlock, insertCaretTarget, type Slot } from '../store/actions';
import type { Editor } from '../store/editor';
import { getChildren, getDepth, getIndex, narrowToSiblings, selectedIds } from '../store/selectors';
import { recordUsage } from './usage';

/** Where the next insert goes, and the block it replaces when that block is an empty paragraph. */
export interface InsertionPoint {
  at: Slot;
  replace: string | null;
}

interface InserterState {
  /** The slot of the + button that opened the library ("Browse all"); null: follow the selection. */
  at: Slot | null;
  /** The quick inserter's search, carried into the library. */
  query: string;
}

const stores = new WeakMap<Editor, StoreApi<InserterState>>();

export function inserterStore(editor: Editor): StoreApi<InserterState> {
  let store = stores.get(editor);
  if (store === undefined) {
    store = createStore<InserterState>()(() => ({ at: null, query: '' }));
    stores.set(editor, store);
  }
  return store;
}

/** Opens the library panel inserting at `at` (the quick inserter's "Browse all"). */
export function openLibrary(editor: Editor, at: Slot | null, query = ''): void {
  inserterStore(editor).setState({ at, query });
  editor.ui.getState().setPanel('inserter', true);
}

function isEmptyText(value: unknown): boolean {
  return value === undefined || value === null || (Array.isArray(value) && value.length === 0) || value === '';
}

/** The insertion point for a click in the library. */
export function insertionPoint(editor: Editor): InsertionPoint {
  const pending = inserterStore(editor).getState().at;
  const s = editor.doc.getState();
  if (pending !== null && (pending.parentId === 'root' || s.byId[pending.parentId] !== undefined)) {
    return { at: { parentId: pending.parentId, index: Math.min(pending.index, getChildren(s, pending.parentId).length) }, replace: null };
  }
  const selection = editor.ui.getState().selection;
  const ids = narrowToSiblings(s, selectedIds(selection));
  const last = ids[ids.length - 1];
  if (last === undefined || s.byId[last] === undefined) return { at: { parentId: 'root', index: getChildren(s, 'root').length }, replace: null };
  const parentId = s.parentOf[last] ?? 'root';
  const block = s.byId[last];
  const replace = ids.length === 1 && block.type === 'core/paragraph' && isEmptyText(block.attrs['text']) ? last : null;
  return { at: { parentId, index: getIndex(s, last) + 1 }, replace };
}

/** The block types the inserter offers at a slot: in the inserter and allowed in that parent at that depth. */
export function insertableDefs(editor: Editor, at: Slot): BlockDef[] {
  const s = editor.doc.getState();
  const parentType = at.parentId === 'root' ? 'root' : s.byId[at.parentId]?.type;
  if (parentType === undefined) return [];
  const depth = getDepth(s, at.parentId) + 1;
  return editor.registry.all().filter((d) => d.inserter !== false && editor.registry.canInsert(parentType, d.type, depth));
}

/** Inserts blocks at a point and moves the caret or the selection to the first one. Null when refused. */
export function insertAt(editor: Editor, blocks: Block[], point: InsertionPoint): string | null {
  const r = point.replace !== null ? editor.actions.replaceBlocks([point.replace], blocks) : editor.actions.insertBlocks(blocks, point.at);
  if (!r.ok) {
    // An empty paragraph that cannot hold the type (a column's child list, say) stays; the block goes after it.
    if (point.replace !== null) return insertAt(editor, blocks, { at: point.at, replace: null });
    return null;
  }
  const id = r.ids[0];
  if (id === undefined) return null;
  const target = blocks.length === 1 ? insertCaretTarget(editor.registry, editor.doc.getState(), id) : null;
  if (target !== null) editor.ui.getState().startTextEditing(target.id, target.attr, 'start');
  else editor.ui.getState().selectBlocks([id], { focus: true });
  inserterStore(editor).setState({ at: null, query: '' });
  return id;
}

/** Inserts a new block of `type` (its defaults and default children). */
export function insertBlockType(editor: Editor, type: string, point: InsertionPoint = insertionPoint(editor)): string | null {
  if (editor.registry.get(type) === undefined) return null;
  const id = insertAt(editor, [createBlock(editor.registry, type)], point);
  if (id !== null) recordUsage(type);
  return id;
}

/** The block for a library item: an image keeps the item's alt text. */
export function blockForMedia(editor: Editor, media: Pick<Media, 'id' | 'mime' | 'alt'>): Block {
  return mediaBlockWithAlt(editor.registry, media.id, media.mime, media.alt);
}

/** Inserts an image, video, audio or file block for a library item. */
export function insertMedia(editor: Editor, media: Pick<Media, 'id' | 'mime' | 'alt'>, point: InsertionPoint = insertionPoint(editor)): string | null {
  const block = blockForMedia(editor, media);
  const id = insertAt(editor, [block], point);
  if (id !== null) recordUsage(block.type);
  return id;
}
