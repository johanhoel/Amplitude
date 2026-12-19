// What the block toolbar and its menu do (PLAN 12.8): each is one store action, so one undo step, followed by a
// selection change. The list view's row menu can call the same functions.
import { renderInline, renderList, renderParagraphs, textOf, type Inline, type ListJSON, type Paragraphs } from '@folio/shared/richtext';
import type { Block, BlockType } from '@folio/shared/schema';
import { insertDefaultBlock, removeAndSelectNeighbor } from '../canvas/BlockShell';
import { mainTextAttr, type ActionResult } from '../store/actions';
import type { Editor } from '../store/editor';
import { getChildren, getIndex, isContainerBlock, narrowToSiblings, toBlock } from '../store/selectors';
import { fieldValue } from '../store/text';

/** The container `Group` in the block menu makes. */
export const GROUP_TYPE = 'core/group';

/** Containers the menu never offers to ungroup: their children cannot stand on their own. */
const KEEP_TOGETHER = new Set(['core/columns', 'core/column', 'core/buttons']);

/** The blocks a toolbar of `id` acts on: the selection when it holds `id`, else the block alone. */
export function actedIds(editor: Editor, id: string): string[] {
  const ui = editor.ui.getState();
  const s = editor.doc.getState();
  const ids = ui.selection.kind === 'blocks' && ui.selection.ids.includes(id) ? ui.selection.ids : [id];
  return narrowToSiblings(s, ids);
}

/** Selects the result of an action; keeps typing when the action replaced the block being typed in. */
function selectResult(editor: Editor, r: ActionResult, wasEditing: boolean): void {
  if (!r.ok || r.ids.length === 0) return;
  const ui = editor.ui.getState();
  if (wasEditing && r.ids.length === 1) {
    const id = r.ids[0] as string;
    const attr = mainTextAttr(editor.registry.get(editor.doc.getState().byId[id]?.type ?? ''));
    if (attr !== null) {
      ui.requestCaret(id, attr, 'end');
      return;
    }
  }
  ui.selectBlocks(r.ids, { focus: !wasEditing });
}

/** True when the blocks can move one step up (-1) or down (1) among their siblings. */
export function canMoveBy(editor: Editor, ids: readonly string[], dir: -1 | 1): boolean {
  const s = editor.doc.getState();
  const first = ids[0];
  const last = ids[ids.length - 1];
  if (first === undefined || last === undefined) return false;
  const kids = getChildren(s, s.parentOf[first] ?? 'root');
  return dir === -1 ? kids.indexOf(first) > 0 : kids.indexOf(last) < kids.length - 1;
}

/** Moves the blocks one position among their siblings (the mover buttons, 12.7). */
export function moveBy(editor: Editor, ids: readonly string[], dir: -1 | 1): ActionResult {
  const s = editor.doc.getState();
  const first = ids[0];
  const last = ids[ids.length - 1];
  if (first === undefined || last === undefined) return { ok: false, reason: 'not_found' };
  const parentId = s.parentOf[first] ?? 'root';
  const kids = getChildren(s, parentId);
  const index = dir === -1 ? kids.indexOf(first) - 1 : kids.indexOf(last) + 2;
  if (index < 0 || index > kids.length) return { ok: false, reason: 'not_found' };
  const r = editor.actions.moveBlocks([...ids], { parentId, index });
  if (r.ok) editor.ui.getState().selectBlocks(r.ids, { anchor: first, focus: editor.ui.getState().editingText === null });
  return r;
}

/** A default block (a paragraph, or the container's only allowed child) before or after the blocks. */
export function insertNextTo(editor: Editor, ids: readonly string[], where: 'before' | 'after'): string | null {
  const s = editor.doc.getState();
  const first = ids[0];
  const last = ids[ids.length - 1];
  if (first === undefined || last === undefined) return null;
  const parentId = s.parentOf[first] ?? 'root';
  const index = where === 'before' ? getIndex(s, first) : getIndex(s, last) + 1;
  return insertDefaultBlock(editor, { parentId, index });
}

export function duplicate(editor: Editor, ids: readonly string[]): ActionResult {
  const r = editor.actions.duplicateBlocks([...ids]);
  if (r.ok) editor.ui.getState().selectBlocks(r.ids, { focus: true });
  return r;
}

export function remove(editor: Editor, ids: readonly string[]): void {
  removeAndSelectNeighbor(editor, [...ids]);
}

/** True when Group can wrap these blocks: the registry has core/group. */
export function canGroup(editor: Editor): boolean {
  return editor.registry.get(GROUP_TYPE)?.container !== undefined;
}

export function group(editor: Editor, ids: readonly string[]): ActionResult {
  const r = editor.actions.group([...ids], GROUP_TYPE);
  if (r.ok) editor.ui.getState().selectBlocks(r.ids, { focus: true });
  return r;
}

/** True when Ungroup applies: a known container with children whose children stand on their own. */
export function canUngroup(editor: Editor, id: string): boolean {
  const s = editor.doc.getState();
  const block = s.byId[id];
  if (block === undefined || !isContainerBlock(s, id) || KEEP_TOGETHER.has(block.type)) return false;
  return editor.registry.get(block.type) !== undefined && getChildren(s, id).length > 0;
}

export function ungroup(editor: Editor, id: string): ActionResult {
  const r = editor.actions.ungroup(id);
  if (r.ok) editor.ui.getState().selectBlocks(r.ids, { focus: true });
  return r;
}

/** Block types every one of `ids` can turn into (the definitions' transforms), registered and in the library. */
export function transformTargets(editor: Editor, ids: readonly string[]): BlockType[] {
  const s = editor.doc.getState();
  let common: BlockType[] | null = null;
  for (const id of ids) {
    const type = s.byId[id]?.type;
    const targets = (type === undefined ? [] : (editor.registry.get(type)?.transforms ?? []))
      .map((tr) => tr.to)
      .filter((to) => {
        const def = editor.registry.get(to);
        return def !== undefined && def.inserter !== false;
      });
    common = common === null ? targets : common.filter((to) => targets.includes(to));
  }
  return [...new Set(common ?? [])];
}

export function transform(editor: Editor, ids: readonly string[], to: BlockType): ActionResult {
  const wasEditing = editor.ui.getState().editingText !== null;
  const r = editor.actions.transform([...ids], to);
  selectResult(editor, r, wasEditing);
  return r;
}

/** Selects the parent of a block (the parent selector, 12.8). */
export function selectParent(editor: Editor, id: string): void {
  const parent = editor.doc.getState().parentOf[id];
  if (parent !== undefined && parent !== 'root') editor.ui.getState().selectBlocks([parent], { focus: true });
}

/** The plain text of a block and its children: every rich text field and every string attribute named text. */
function plainTextOf(editor: Editor, block: Block): string[] {
  const out: string[] = [];
  const def = editor.registry.get(block.type);
  for (const [attr, field] of Object.entries(def?.richText ?? {})) {
    if (attr.includes('*')) continue;
    const text = textOf(fieldValue(field.kind, block.attrs[attr])).trim();
    if (text !== '') out.push(text);
  }
  if (typeof block.attrs['code'] === 'string' && block.attrs['code'] !== '') out.push(block.attrs['code']);
  for (const kid of block.inner ?? []) out.push(...plainTextOf(editor, kid));
  return out;
}

/** HTML for the clipboard: the text blocks as the elements the paste converter reads back (12.4). */
function htmlOf(editor: Editor, block: Block): string {
  const a = block.attrs;
  switch (block.type) {
    case 'core/paragraph':
      return `<p>${renderInline(fieldValue('inline', a['text']) as Inline).toString()}</p>`;
    case 'core/heading': {
      const level = typeof a['level'] === 'number' && a['level'] >= 1 && a['level'] <= 6 ? a['level'] : 2;
      return `<h${level}>${renderInline(fieldValue('inline', a['text']) as Inline).toString()}</h${level}>`;
    }
    case 'core/list':
      return renderList(fieldValue('list', a['items']) as ListJSON).toString();
    case 'core/quote':
      return `<blockquote>${renderParagraphs(fieldValue('paragraphs', a['body']) as Paragraphs).toString()}</blockquote>`;
    default: {
      const inner = (block.inner ?? []).map((kid) => htmlOf(editor, kid)).join('');
      if (inner !== '') return inner;
      const attr = mainTextAttr(editor.registry.get(block.type));
      if (attr === null) return '';
      const field = editor.registry.get(block.type)?.richText?.[attr];
      const value = fieldValue(field?.kind ?? 'inline', a[attr]);
      return field?.kind === 'inline' || field === undefined ? `<p>${renderInline(value as Inline).toString()}</p>` : '';
    }
  }
}

/** What Copy puts on the clipboard: the blocks as JSON, HTML and plain text. */
export function clipboardData(editor: Editor, ids: readonly string[]): { json: string; html: string; text: string } {
  const s = editor.doc.getState();
  const blocks = ids.map((id) => toBlock(s, id)).filter((b): b is Block => b !== undefined);
  const json = JSON.stringify(blocks);
  const body = blocks.map((b) => htmlOf(editor, b)).join('');
  const html = `<div data-folio-blocks="${json.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')}">${body}</div>`;
  const text = blocks.flatMap((b) => plainTextOf(editor, b)).join('\n\n');
  return { json, html, text };
}

/** Copies the blocks to the system clipboard. False when the browser refuses. */
export async function copy(editor: Editor, ids: readonly string[]): Promise<boolean> {
  const { html, text } = clipboardData(editor, ids);
  const clipboard = typeof navigator === 'undefined' ? undefined : navigator.clipboard;
  if (clipboard === undefined) return false;
  try {
    if (typeof ClipboardItem !== 'undefined' && typeof clipboard.write === 'function') {
      await clipboard.write([
        new ClipboardItem({
          'text/html': new Blob([html], { type: 'text/html' }),
          'text/plain': new Blob([text], { type: 'text/plain' }),
        }),
      ]);
    } else {
      await clipboard.writeText(text);
    }
    return true;
  } catch {
    return false;
  }
}
