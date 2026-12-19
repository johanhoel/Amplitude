// Tab and Backspace on the top-level items of a list field (PLAN 12.4). The live editor's document is the list
// itself, so ProseMirror's list commands cannot wrap or lift a top-level item; these do it on the stored value.
// Neither changes the order of the text, so the caret stays at the same text offset.
import { MAX_LIST_DEPTH, type Inline, type ListItem, type ListJSON } from '@folio/shared/richtext';
import { appendToField } from '../store/text';

/** Levels of nested lists inside an item (0 for an item without children). */
function itemHeight(item: ListItem): number {
  let h = 0;
  for (const nested of item.content.slice(1) as ListJSON[]) {
    for (const child of nested.content) h = Math.max(h, 1 + itemHeight(child));
  }
  return h;
}

/**
 * Tab on top-level item `index`: it becomes the last child of the item before it, in that item's last nested
 * list when there is one. Null when there is no item before, or the list would nest deeper than 4.
 */
export function sinkItem(list: ListJSON, index: number): ListJSON | null {
  if (index <= 0 || index >= list.content.length) return null;
  const item = list.content[index] as ListItem;
  if (2 + itemHeight(item) > MAX_LIST_DEPTH) return null;
  const copy = structuredClone(list);
  const prev = copy.content[index - 1] as ListItem;
  const moved = copy.content.splice(index, 1)[0] as ListItem;
  const nested = prev.content.slice(1) as ListJSON[];
  const last = nested[nested.length - 1];
  if (last !== undefined) last.content.push(moved);
  else prev.content.push({ type: list.type, content: [moved] });
  return copy;
}

/**
 * Backspace at the start of top-level item `index`: its text joins the last line before it (the deepest last
 * item of the item before), and its nested items follow that line's nested items.
 */
export function joinItem(list: ListJSON, index: number): ListJSON | null {
  if (index <= 0 || index >= list.content.length) return null;
  const copy = structuredClone(list);
  const prev = copy.content[index - 1] as ListItem;
  const item = copy.content.splice(index, 1)[0] as ListItem;
  const [para, ...children] = item.content;
  const text: Inline = para.content ?? [];
  const joined = appendToField('list', { type: list.type, content: [prev] }, text) as ListJSON;
  const target = joined.content[0] as ListItem;
  for (const child of children) {
    const nested = target.content.slice(1) as ListJSON[];
    const last = nested[nested.length - 1];
    if (last !== undefined && last.type === child.type) last.content.push(...child.content);
    else target.content.push(child);
  }
  copy.content[index - 1] = target;
  return copy;
}

/** Depth of the deepest item: 1 for a flat list. */
export function listDepth(list: ListJSON): number {
  let depth = 1;
  for (const item of list.content) depth = Math.max(depth, 1 + itemHeight(item));
  return depth;
}
