// Moving blocks one place without a drag (PLAN 12.7, 13.11, WCAG 2.5.7), for the list view's row menu and its
// Ctrl+Shift+Up and Down. One moveBlocks, so one undo step, and the live region says where the blocks went.
// The block toolbar has its own mover buttons and "Move to" dialog (toolbar/), which the list view reuses.
import type { Translate } from '@folio/shared/i18n';
import type { ActionResult } from '../store/actions';
import type { Editor } from '../store/editor';
import { getChildren, narrowToSiblings } from '../store/selectors';
import { moveMessage } from './announcements';
import type { Dragged, Slot, SlotRules } from './slots';

const rulesOf = (editor: Editor): SlotRules => ({ state: editor.doc.getState(), registry: editor.registry });

/** The blocks a mover or "Move to" acts on: the selection's siblings when it holds `blockId`, else the block. */
export function moverIds(editor: Editor, blockId: string): string[] {
  const s = editor.doc.getState();
  const sel = editor.ui.getState().selection;
  if (sel.kind === 'blocks' && sel.ids.includes(blockId)) {
    const ids = narrowToSiblings(s, sel.ids);
    if (ids.includes(blockId)) return ids;
  }
  return s.byId[blockId] === undefined ? [] : [blockId];
}

/** The slot one place before (-1) or after (1) the blocks among their siblings, or null at that end. */
export function stepSlot(editor: Editor, ids: readonly string[], direction: -1 | 1): Slot | null {
  const s = editor.doc.getState();
  const moving = narrowToSiblings(s, ids);
  const first = moving[0];
  const last = moving[moving.length - 1];
  if (first === undefined || last === undefined) return null;
  const parentId = s.parentOf[first] ?? 'root';
  const kids = getChildren(s, parentId);
  const index = direction === -1 ? kids.indexOf(first) - 1 : kids.indexOf(last) + 2;
  return index < 0 || index > kids.length ? null : { parentId, index };
}

/** Moves the blocks one place among their siblings and says where they went. */
export function moveByOne(editor: Editor, ids: readonly string[], direction: -1 | 1, t: Translate, announce: (text: string) => void): ActionResult | null {
  const slot = stepSlot(editor, ids, direction);
  if (slot === null) return null;
  const dragged: Dragged = { kind: 'move', ids };
  const message = moveMessage({ ...rulesOf(editor), t }, dragged, slot);
  const result = editor.actions.moveBlocks([...ids], slot);
  if (result.ok) announce(message);
  return result;
}
