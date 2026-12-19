// The list view's tree logic (PLAN 12.8), kept apart from React so it can be tested alone: which rows show (the
// children of a collapsed container are hidden), which row takes Tab, multi-select by Shift and Ctrl on one
// parent's children, and the anchor a rename may set.
import { ANCHOR_RE } from '@folio/shared/schema';
import type { DocState } from '../store/doc-store';
import type { Selection } from '../store/ui-store';

type TreeView = Pick<DocState, 'children' | 'parentOf'>;

export interface VisibleRow {
  id: string;
  parentId: string;
  /** 1 for a block at the top of the page (aria-level). */
  level: number;
}

/** The rows on show, in document order: every block whose ancestors are all expanded. */
export function visibleRows(state: Pick<DocState, 'children'>, collapsed: Readonly<Record<string, boolean>>): VisibleRow[] {
  const out: VisibleRow[] = [];
  const walk = (parentId: string, level: number) => {
    for (const id of state.children[parentId] ?? []) {
      out.push({ id, parentId, level });
      if (state.children[id] !== undefined && collapsed[id] !== true) walk(id, level + 1);
    }
  };
  walk('root', 1);
  return out;
}

/**
 * The row that takes Tab (roving tabindex): the focused row while focus is in the tree, else the block selected
 * in the canvas, else the row focused last, else the first row.
 */
export function tabStop(visible: readonly string[], active: string | null, anchor: string | null, focusInside: boolean): string | null {
  const shows = (id: string | null): id is string => id !== null && visible.includes(id);
  if (focusInside && shows(active)) return active;
  if (shows(anchor)) return anchor;
  if (shows(active)) return active;
  return visible[0] ?? null;
}

/** The block a selection centers on: the anchor of a block selection, or the block being typed in. */
export function selectionAnchor(selection: Selection): string | null {
  if (selection.kind === 'blocks') return selection.anchor;
  if (selection.kind === 'text') return selection.id;
  return null;
}

/**
 * Shift+click or Shift+arrow: the blocks from the selection's anchor to `id` when both have the same parent;
 * otherwise `id` alone, since a selection never spans parents (12.8).
 */
export function rangeSelection(state: TreeView, selection: Selection, id: string): { ids: string[]; anchor: string } {
  const anchor = selectionAnchor(selection);
  const parentId = state.parentOf[id] ?? 'root';
  if (anchor === null || anchor === id || (state.parentOf[anchor] ?? 'root') !== parentId) return { ids: [id], anchor: id };
  const kids = state.children[parentId] ?? [];
  const from = kids.indexOf(anchor);
  const to = kids.indexOf(id);
  if (from < 0 || to < 0) return { ids: [id], anchor: id };
  return { ids: kids.slice(Math.min(from, to), Math.max(from, to) + 1), anchor };
}

/** Ctrl or Cmd+click: adds or takes out one block among the selected siblings; another parent starts over. */
export function toggledSelection(state: TreeView, selection: Selection, id: string): { ids: string[]; anchor: string } | null {
  if (selection.kind !== 'blocks') return { ids: [id], anchor: id };
  const parentId = state.parentOf[id] ?? 'root';
  const sameParent = selection.ids.every((s) => (state.parentOf[s] ?? 'root') === parentId);
  if (!sameParent) return { ids: [id], anchor: id };
  const kids = state.children[parentId] ?? [];
  const next = selection.ids.includes(id) ? selection.ids.filter((s) => s !== id) : [...selection.ids, id];
  if (next.length === 0) return null;
  next.sort((a, b) => kids.indexOf(a) - kids.indexOf(b));
  return { ids: next, anchor: next.includes(selection.anchor) ? selection.anchor : (next[0] as string) };
}

/**
 * What the rename field turns into an anchor: trimmed, lower case, spaces as hyphens. '' removes the anchor;
 * null when the result is still not a valid anchor (a letter first, then letters, digits and hyphens).
 */
export function normalizeAnchor(text: string): string | null {
  const value = text.trim().toLowerCase().replace(/\s+/g, '-');
  if (value === '') return '';
  return ANCHOR_RE.test(value) ? value : null;
}
