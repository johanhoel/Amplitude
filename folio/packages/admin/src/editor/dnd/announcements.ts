// What the shell's polite live region says during a drag (PLAN 12.7, 13.11): one string per event, in the admin
// language. Lift "Picked up Heading. Position 3 of 12 in Columns, column 1", move "Heading moved to position 4
// of 12 in Columns, column 2", drop "Heading dropped at position 4 of 12 ...", cancel "Move canceled. Heading is
// back at position 3 of 12 ...", and a refused slot "Heading cannot go into Columns, column 2". Every string is
// in locales/admin/editor/dnd/ in all five shipped languages, with the same placeholders.
import type { Translate } from '@folio/shared/i18n';
import type { Slot } from '../store/actions';
import { currentPosition, movingIds, positionAfterDrop, type Dragged, type SlotRules } from './slots';

export type DndEvent = 'lift' | 'move' | 'drop' | 'cancel' | 'refused';

// i18n-keys: editor.dnd.lift editor.dnd.lift_new editor.dnd.move editor.dnd.drop editor.dnd.cancel
// i18n-keys: editor.dnd.cancel_new editor.dnd.refused editor.dnd.where editor.dnd.where_root editor.dnd.page
// i18n-keys: editor.dnd.column editor.dnd.blocks editor.dnd.instructions editor.dnd.role_description
/** The message keys of each event, with the placeholders every language must keep. */
export const ANNOUNCEMENTS: Readonly<Record<DndEvent, readonly { key: string; placeholders: readonly string[] }[]>> = {
  lift: [
    { key: 'editor.dnd.lift', placeholders: ['block', 'position', 'count', 'where'] },
    { key: 'editor.dnd.lift_new', placeholders: ['block'] },
  ],
  move: [{ key: 'editor.dnd.move', placeholders: ['block', 'position', 'count', 'where'] }],
  drop: [{ key: 'editor.dnd.drop', placeholders: ['block', 'position', 'count', 'where'] }],
  cancel: [
    { key: 'editor.dnd.cancel', placeholders: ['block', 'position', 'count', 'where'] },
    { key: 'editor.dnd.cancel_new', placeholders: ['block'] },
  ],
  refused: [{ key: 'editor.dnd.refused', placeholders: ['block', 'parent'] }],
};

/** The parts the event messages are built from. */
export const ANNOUNCEMENT_PARTS: readonly { key: string; placeholders: readonly string[] }[] = [
  { key: 'editor.dnd.where', placeholders: ['parent'] },
  { key: 'editor.dnd.where_root', placeholders: [] },
  { key: 'editor.dnd.page', placeholders: [] },
  { key: 'editor.dnd.column', placeholders: ['columns', 'position'] },
  { key: 'editor.dnd.blocks', placeholders: ['count'] },
];

export interface AnnounceContext extends SlotRules {
  t: Translate;
}

function typeTitle(ctx: AnnounceContext, type: string): string {
  const key = ctx.registry.get(type)?.title;
  return key === undefined ? type : ctx.t(key);
}

/** The dragged blocks as the messages name them: the block's title, or "3 blocks". */
export function draggedName(ctx: AnnounceContext, dragged: Dragged): string {
  const types = dragged.kind === 'move' ? movingIds(ctx, dragged).map((id) => ctx.state.byId[id]?.type ?? '') : dragged.blocks.map((b) => b.type);
  if (types.length === 1) return typeTitle(ctx, types[0] as string);
  return ctx.t('editor.dnd.blocks', { count: types.length });
}

/** A container as the messages name it: "the page", "Group", or "Columns, column 2" for a column. */
export function containerName(ctx: AnnounceContext, containerId: string): string {
  if (containerId === 'root') return ctx.t('editor.dnd.page');
  const rec = ctx.state.byId[containerId];
  if (rec === undefined) return containerId;
  const parentId = ctx.state.parentOf[containerId];
  const parent = parentId === undefined || parentId === 'root' ? undefined : ctx.state.byId[parentId];
  if (rec.type === 'core/column' && parent !== undefined) {
    const position = (ctx.state.children[parentId as string] ?? []).indexOf(containerId) + 1;
    return ctx.t('editor.dnd.column', { columns: typeTitle(ctx, parent.type), position });
  }
  return typeTitle(ctx, rec.type);
}

/** "in Columns, column 1" or "on the page". */
export function whereText(ctx: AnnounceContext, containerId: string): string {
  return containerId === 'root' ? ctx.t('editor.dnd.where_root') : ctx.t('editor.dnd.where', { parent: containerName(ctx, containerId) });
}

function placeMessage(ctx: AnnounceContext, key: string, dragged: Dragged, parentId: string, position: number, count: number): string {
  return ctx.t(key, { block: draggedName(ctx, dragged), position, count, where: whereText(ctx, parentId) });
}

/** Picked up: where the blocks are now (new blocks have no place yet). */
export function liftMessage(ctx: AnnounceContext, dragged: Dragged): string {
  const first = movingIds(ctx, dragged)[0];
  if (first === undefined) return ctx.t('editor.dnd.lift_new', { block: draggedName(ctx, dragged) });
  const at = currentPosition(ctx, first);
  return placeMessage(ctx, 'editor.dnd.lift', dragged, at.parentId, at.position, at.count);
}

/** Moved over a slot: where the blocks would be after a drop there. Uses the document before the drop. */
export function moveMessage(ctx: AnnounceContext, dragged: Dragged, slot: Slot): string {
  const at = positionAfterDrop(ctx, slot, dragged);
  return placeMessage(ctx, 'editor.dnd.move', dragged, slot.parentId, at.position, at.count);
}

/** Dropped: where the blocks end up. Uses the document before the drop. */
export function dropMessage(ctx: AnnounceContext, dragged: Dragged, slot: Slot): string {
  const at = positionAfterDrop(ctx, slot, dragged);
  return placeMessage(ctx, 'editor.dnd.drop', dragged, slot.parentId, at.position, at.count);
}

/** Canceled: the blocks are back where they were, or new blocks were not added. */
export function cancelMessage(ctx: AnnounceContext, dragged: Dragged): string {
  const first = movingIds(ctx, dragged)[0];
  if (first === undefined) return ctx.t('editor.dnd.cancel_new', { block: draggedName(ctx, dragged) });
  const at = currentPosition(ctx, first);
  return placeMessage(ctx, 'editor.dnd.cancel', dragged, at.parentId, at.position, at.count);
}

/** Over a container that refuses the blocks (canInsert, maxChildren or minChildren). */
export function refusedMessage(ctx: AnnounceContext, dragged: Dragged, containerId: string): string {
  return ctx.t('editor.dnd.refused', { block: draggedName(ctx, dragged), parent: containerName(ctx, containerId) });
}
