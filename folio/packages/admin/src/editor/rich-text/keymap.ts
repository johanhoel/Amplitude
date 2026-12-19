// The block keymap of a live rich text field (PLAN 12.4): Enter splits the block (splitText), Backspace at the
// start merges it into the block before (mergeWithPrevious), Delete at the end merges the next block in, arrows
// at the first or last line move into the neighboring block at the same x, Escape leaves the text, Ctrl/Cmd+K
// opens the link popover, and the store's undo replaces TipTap's. Each handler is exported for the tests.
import { MARK_TYPES, MAX_LIST_DEPTH, type RichTextKind } from '@folio/shared/richtext';
import { Extension, type Editor as TiptapEditor } from '@tiptap/react';
import { handleBlockKey } from '../canvas/BlockShell';
import { isTextBlock, mainTextAttr, type ActionResult } from '../store/actions';
import type { Editor } from '../store/editor';
import { getChildren, isContainerBlock, neighborInOrder, nextSibling } from '../store/selectors';
import type { CaretTarget } from '../store/ui-store';
import { docToValue, valueToDoc } from './fields';
import { joinItem, sinkItem } from './list-ops';
import { openLinkPopover } from './live';
import {
  inFirstTextblock,
  inLastTextblock,
  offsetAt,
  placeAt,
  posAtOffset,
  posAtPlace,
  textblocksOf,
  totalOffset,
  type TextPlace,
} from './positions';

/** The field a live editor edits. */
export interface FieldContext {
  editor: Editor;
  id: string;
  attr: string;
  kind: RichTextKind;
  /** The block's main text of a text block: Backspace and Delete at the edges merge with the neighbors. */
  merges: boolean;
}

/** Moves the caret or the selection the way an action asks. */
export function applyResult(editor: Editor, r: ActionResult): void {
  if (!r.ok) return;
  const ui = editor.ui.getState();
  if (r.caret !== undefined) ui.requestCaret(r.caret.id, r.caret.attr, r.caret.target);
  else if (r.select !== undefined && r.select.length > 0) ui.selectBlocks(r.select, { focus: true });
  else if (r.ids.length > 0) ui.selectBlocks(r.ids, { focus: true });
}

/** Writes a new list value into the live editor and puts the caret at `place` (text block index and offset). */
function replaceList(tt: TiptapEditor, value: unknown, place: TextPlace): void {
  tt.commands.setContent(valueToDoc('list', value), { emitUpdate: true });
  tt.commands.setTextSelection(posAtPlace(tt.state.doc, place));
}

export function enterKey(tt: TiptapEditor, ctx: FieldContext): boolean {
  const { actions } = ctx.editor;
  if (ctx.kind === 'inline') {
    if (!tt.state.selection.empty) tt.commands.deleteSelection();
    const at = offsetAt(tt.state.doc, tt.state.selection.from);
    applyResult(ctx.editor, actions.splitText(ctx.id, ctx.attr, at));
    return true;
  }
  const { selection } = tt.state;
  if (!selection.empty) return false;
  const { $from } = selection;
  if (ctx.kind === 'paragraphs') {
    if ($from.parent.content.size > 0) return false;
    applyResult(ctx.editor, actions.splitText(ctx.id, ctx.attr, $from.index(0)));
    return true;
  }
  // list: the doc is the list, so a paragraph of a top-level item sits at depth 2.
  const item = $from.node($from.depth - 1);
  if ($from.parent.content.size === 0 && item.childCount === 1) {
    if ($from.depth === 2) {
      applyResult(ctx.editor, actions.splitText(ctx.id, ctx.attr, $from.index(0)));
    } else {
      tt.commands.liftListItem('listItem');
    }
    return true;
  }
  // Never let Enter fall through to splitBlock, which would put two paragraphs in one item.
  tt.commands.splitListItem('listItem');
  return true;
}

export function backspaceKey(tt: TiptapEditor, ctx: FieldContext): boolean {
  const { selection, doc } = tt.state;
  if (!selection.empty || selection.$from.parentOffset !== 0) return false;
  const { $from } = selection;
  if (ctx.kind === 'list' && $from.depth === 2 && $from.index(0) > 0) {
    const joined = joinItem(docToValue(tt.getJSON(), 'list', MARK_TYPES), $from.index(0));
    // The item's text goes to the end of the text block before it.
    const { index } = placeAt(doc, selection.from);
    const before = textblocksOf(doc)[index - 1];
    if (joined !== null && before !== undefined) replaceList(tt, joined, { index: index - 1, offset: before.size });
    return true;
  }
  if (!inFirstTextblock(doc, selection.from)) return false;
  if (ctx.kind === 'list' && $from.depth !== 2) return false;
  if (!ctx.merges) return false;
  applyResult(ctx.editor, ctx.editor.actions.mergeWithPrevious(ctx.id));
  return true;
}

export function deleteKey(tt: TiptapEditor, ctx: FieldContext): boolean {
  const { selection, doc } = tt.state;
  if (!selection.empty || offsetAt(doc, selection.from) !== totalOffset(doc) || !inLastTextblock(doc, selection.from)) return false;
  if (!ctx.merges) return false;
  const s = ctx.editor.doc.getState();
  const next = nextSibling(s, ctx.id);
  if (next === null) return true;
  const nextDef = ctx.editor.registry.get(s.byId[next]?.type ?? '');
  if (!isTextBlock(nextDef)) {
    ctx.editor.ui.getState().selectBlocks([next], { focus: true });
    return true;
  }
  applyResult(ctx.editor, ctx.editor.actions.mergeWithPrevious(next));
  return true;
}

/** The rich text attributes of a block that the arrows visit, in order (no path patterns such as table cells). */
function textStops(editor: Editor, id: string): string[] {
  const def = editor.registry.get(editor.doc.getState().byId[id]?.type ?? '');
  return Object.keys(def?.richText ?? {}).filter((k) => !k.includes('*'));
}

/** The caret's x on screen, or null where there is no layout (tests). */
function caretX(tt: TiptapEditor): number | null {
  try {
    const x = tt.view.coordsAtPos(tt.state.selection.from).left;
    return Number.isFinite(x) ? x : null;
  } catch {
    return null;
  }
}

export type ArrowDir = 'up' | 'down' | 'left' | 'right';

export function arrowKey(tt: TiptapEditor, ctx: FieldContext, dir: ArrowDir): boolean {
  const { selection, doc } = tt.state;
  if (!selection.empty) return false;
  const back = dir === 'up' || dir === 'left';
  const offset = offsetAt(doc, selection.from);
  const total = totalOffset(doc);
  if (dir === 'left' && offset !== 0) return false;
  if (dir === 'right' && offset !== total) return false;
  if (dir === 'up' || dir === 'down') {
    if (!(back ? inFirstTextblock(doc, selection.from) : inLastTextblock(doc, selection.from))) return false;
    let atEdge: boolean;
    try {
      atEdge = tt.view.endOfTextblock(dir);
    } catch {
      atEdge = back ? offset === 0 : offset === total;
    }
    if (!atEdge) return false;
  }
  const x = caretX(tt);
  const target: CaretTarget =
    dir === 'left' ? 'end' : dir === 'right' ? 'start' : x === null ? (back ? 'end' : 'start') : { x, edge: back ? 'bottom' : 'top' };
  const { editor } = ctx;
  const ui = editor.ui.getState();

  // Another field of the same text block first (a quote's body and citation).
  const own = textStops(editor, ctx.id);
  const def = editor.registry.get(editor.doc.getState().byId[ctx.id]?.type ?? '');
  if (isTextBlock(def)) {
    const sibling = own[own.indexOf(ctx.attr) + (back ? -1 : 1)];
    if (own.includes(ctx.attr) && sibling !== undefined) {
      ui.requestCaret(ctx.id, sibling, target);
      return true;
    }
  }
  const s = editor.doc.getState();
  const next = neighborInOrder(s, ctx.id, back ? -1 : 1, (cand) => !isContainerBlock(s, cand) || getChildren(s, cand).length === 0);
  if (next === null) return false;
  const nextDef = editor.registry.get(s.byId[next]?.type ?? '');
  if (isTextBlock(nextDef)) {
    const stops = textStops(editor, next);
    const attr = (back ? stops[stops.length - 1] : stops[0]) ?? mainTextAttr(nextDef);
    if (attr !== null) {
      ui.requestCaret(next, attr, target);
      return true;
    }
  }
  ui.selectBlocks([next], { focus: true });
  return true;
}

export function tabKey(tt: TiptapEditor, ctx: FieldContext, shift: boolean): boolean {
  if (ctx.kind !== 'list') return false;
  const { $from } = tt.state.selection;
  if ($from.depth !== 2) {
    // Nested items: ProseMirror's own commands work there.
    if (shift) tt.commands.liftListItem('listItem');
    else if (!tt.can().sinkListItem('listItem') || nestedTooDeep(tt)) return true;
    else tt.commands.sinkListItem('listItem');
    return true;
  }
  if (shift) return true;
  const sunk = sinkItem(docToValue(tt.getJSON(), 'list', MARK_TYPES), $from.index(0));
  if (sunk !== null) replaceList(tt, sunk, placeAt(tt.state.doc, tt.state.selection.from));
  return true;
}

/** True when sinking the item at the caret would nest the list deeper than 4 levels. */
function nestedTooDeep(tt: TiptapEditor): boolean {
  const { $from } = tt.state.selection;
  // doc > item > (list > item)* > paragraph: the item's level is depth / 2.
  const level = $from.depth / 2;
  const item = $from.node($from.depth - 1);
  // Levels of items nested under this one.
  let below = 0;
  const walk = (node: typeof item, d: number) => {
    node.forEach((child) => {
      if (child.type.name === 'listItem') below = Math.max(below, d);
      walk(child, child.type.name === 'listItem' ? d + 1 : d);
    });
  };
  walk(item, 1);
  return level + 1 + below > MAX_LIST_DEPTH;
}

export function selectAllKey(tt: TiptapEditor, ctx: FieldContext): boolean {
  const { selection, doc } = tt.state;
  const start = posAtOffset(doc, 0);
  const end = posAtOffset(doc, totalOffset(doc), 'after');
  const whole = selection.from <= start && selection.to >= end;
  if (!whole) return false;
  const editor = ctx.editor;
  editor.ui.getState().selectBlocks([...getChildren(editor.doc.getState(), 'root')], { focus: true });
  return true;
}

/** The block shortcuts that also work while typing (12.4): duplicate, insert before or after, remove, move. */
export function blockShortcutInText(ctx: FieldContext, event: KeyboardEvent): boolean {
  const mod = event.ctrlKey || event.metaKey;
  const isBlockShortcut =
    (mod && event.shiftKey && (event.key === 'D' || event.key === 'd')) ||
    (mod && event.altKey && (event.code === 'KeyT' || event.code === 'KeyY')) ||
    (event.shiftKey && event.altKey && !mod && event.code === 'KeyZ') ||
    (mod && event.shiftKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown'));
  if (!isBlockShortcut) return false;
  return handleBlockKey(ctx.editor, ctx.id, event);
}

export interface KeymapOptions {
  context: (() => FieldContext) | null;
}

/** The keymap extension, ahead of StarterKit's own (priority 1000). */
export const FolioKeymap = Extension.create<KeymapOptions>({
  name: 'folioKeymap',
  priority: 1000,

  addOptions() {
    return { context: null };
  },

  addKeyboardShortcuts() {
    const ctx = () => this.options.context?.() ?? null;
    const run = (fn: (tt: TiptapEditor, c: FieldContext) => boolean) => () => {
      const c = ctx();
      return c === null ? false : fn(this.editor, c);
    };
    return {
      Enter: run(enterKey),
      Backspace: run(backspaceKey),
      Delete: run(deleteKey),
      ArrowUp: run((tt, c) => arrowKey(tt, c, 'up')),
      ArrowDown: run((tt, c) => arrowKey(tt, c, 'down')),
      ArrowLeft: run((tt, c) => arrowKey(tt, c, 'left')),
      ArrowRight: run((tt, c) => arrowKey(tt, c, 'right')),
      Tab: run((tt, c) => tabKey(tt, c, false)),
      'Shift-Tab': run((tt, c) => tabKey(tt, c, true)),
      Escape: run((_tt, c) => {
        c.editor.ui.getState().stopTextEditing();
        return true;
      }),
      'Mod-k': run((_tt, c) => {
        openLinkPopover(c.editor);
        return true;
      }),
      'Mod-z': run((_tt, c) => {
        c.editor.undo();
        return true;
      }),
      'Shift-Mod-z': run((_tt, c) => {
        c.editor.redo();
        return true;
      }),
      'Mod-y': run((_tt, c) => {
        c.editor.redo();
        return true;
      }),
      'Mod-a': run(selectAllKey),
    };
  },
});
