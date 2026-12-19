// Every change to the document (PLAN 12.3). Each action is one immer produceWithPatches call, so it is one undo
// step (typing coalesces, 12.3). Inserts and moves check registry.canInsert and LIMITS first and refuse with a
// notice, so an invalid tree never reaches the store. Actions change the document only; the caller moves the
// selection, using the ids and caret an action returns.
import type { BlockDef, BlockRegistry } from '@folio/shared/registry';
import type { Inline, ListJSON, Paragraphs, RichTextKind } from '@folio/shared/richtext';
import { BLOCK_ID_RE, LIMITS, cloneWithNewIds, newBlockId, normalize, walk } from '@folio/shared/schema';
import type { Block, BlockId, BlockType, FolioDoc } from '@folio/shared/schema';
import { produceWithPatches, type Draft } from 'immer';
import type { StoreApi } from 'zustand/vanilla';
import type { DocFields, DocState, DocStore } from './doc-store';
import type { History } from './history';
import {
  blockCount,
  getChildren,
  getDepth,
  getIndex,
  getSubtreeHeight,
  getSubtreeIds,
  isContainerBlock,
  isWithin,
  narrowToSiblings,
  previousSibling,
  toBlock,
} from './selectors';
import {
  appendToField,
  fieldKind,
  fieldValue,
  filterInlineMarks,
  inlineLength,
  isEmptyValue,
  sliceInline,
  takeFirstLine,
} from './text';
import type { CaretTarget, EditorNotice, UiStore } from './ui-store';

/** Where blocks go: a parent ('root' for the document) and an index among its children. */
export interface Slot {
  parentId: BlockId | 'root';
  index: number;
}

export type Refusal =
  | 'not_found'
  | 'not_allowed'
  | 'too_deep'
  | 'too_many_blocks'
  | 'max_children'
  | 'min_children'
  | 'inside_itself'
  | 'no_transform';

export type ActionResult =
  | {
      ok: true;
      /** The blocks the action made or moved (inserted, duplicated, the new paragraph of a split). */
      ids: string[];
      /** Where the caret should go next (split, merge). */
      caret?: { id: string; attr: string; target: CaretTarget };
      /** Blocks to select when the action changed nothing (Backspace before an image selects the image). */
      select?: string[];
    }
  | { ok: false; reason: Refusal };

export interface EditorActions {
  insertBlocks(blocks: Block[], at: Slot): ActionResult;
  removeBlocks(ids: string[]): ActionResult;
  moveBlocks(ids: string[], to: Slot): ActionResult;
  duplicateBlocks(ids: string[]): ActionResult;
  updateAttrs(id: string, patch: Record<string, unknown>, opts?: { coalesce?: string }): ActionResult;
  replaceBlocks(ids: string[], blocks: Block[]): ActionResult;
  transform(ids: string[], to: BlockType): ActionResult;
  group(ids: string[], type: BlockType): ActionResult;
  ungroup(id: string): ActionResult;
  /**
   * Enter in rich text. For an inline field `at` is the caret offset: the text after it goes into a new paragraph
   * after the block (an empty paragraph goes before the block when the caret is at the start of a non-empty
   * field). For a list or paragraphs field `at` is the index of the empty top-level item or paragraph the caret is
   * in: the field ends there, a paragraph follows, and the items after it move into a new block of the same type.
   */
  splitText(id: string, attr: string, at: number): ActionResult;
  /**
   * Backspace at the start of a text block: its first line joins the end of the previous block. An empty block
   * is removed instead; when the previous block has no text, it is selected (`select`) and nothing changes.
   */
  mergeWithPrevious(id: string): ActionResult;
  /** Columns: changes ratios and columns together; blocks of removed columns go to the end of the last one left. */
  setColumnsCount(id: string, n: number): ActionResult;
  setFields(patch: Partial<DocFields>, opts?: { coalesce?: string }): ActionResult;
  applyTemplate(doc: FolioDoc, mode: 'replace' | 'append'): ActionResult;
  /** Restores a revision or an autosave: the whole document, ids kept, as one undo step. */
  replaceDocument(doc: FolioDoc): ActionResult;
}

export interface ActionDeps {
  doc: DocStore;
  ui: StoreApi<UiStore>;
  history: History;
  registry: BlockRegistry;
}

const PARAGRAPH = 'core/paragraph';
/** Blocks whose Enter splits the text (12.4); other inline fields get an empty paragraph after the block. */
const SPLITTING = new Set(['core/paragraph', 'core/heading']);

/** A new block of `type` with its defaults, the default children of a container, and a new id. */
export function createBlock(
  registry: Pick<BlockRegistry, 'get'>,
  type: BlockType,
  attrs: Record<string, unknown> = {},
  inner?: Block[],
): Block {
  const def = registry.get(type);
  const block: Block = { id: newBlockId(), type, attrs: { ...(def?.defaults() ?? {}), ...attrs } };
  if (def !== undefined && def.version !== 1) block.v = def.version;
  if (inner !== undefined) block.inner = inner;
  else if (def?.container !== undefined) block.inner = def.container.defaultInner ? cloneWithNewIds(def.container.defaultInner()) : [];
  return block;
}

/**
 * The first rich text attribute of a block definition (text, items, body, caption), or null. Path patterns such
 * as a table's 'rows.*.*' are cells, not one field, and are skipped.
 */
export function mainTextAttr(def: BlockDef | undefined): string | null {
  const keys = def?.richText ? Object.keys(def.richText) : [];
  return keys.find((k) => !k.includes('*')) ?? null;
}

/**
 * The field the caret goes to when a block arrives from the inserter, the slash menu or a paste: its main text, or
 * for a container of one text block type (Buttons) its first child's. Null: the block itself takes focus.
 */
export function insertCaretTarget(registry: BlockRegistry, s: DocState, id: string): { id: string; attr: string } | null {
  const def = registry.get(s.byId[id]?.type ?? '');
  const attr = mainTextAttr(def);
  if (attr !== null) return { id, attr };
  const first = getChildren(s, id)[0];
  if (def?.container?.allowedChildren?.length !== 1 || first === undefined) return null;
  const childAttr = mainTextAttr(registry.get(s.byId[first]?.type ?? ''));
  return childAttr === null ? null : { id: first, attr: childAttr };
}

/**
 * A block whose text can merge with its neighbors (12.4 keymap): a text-category block whose rich text fields
 * are all plain attributes (a table, with its cells, is not one).
 */
export function isTextBlock(def: BlockDef | undefined): boolean {
  if (def === undefined || def.category !== 'text' || mainTextAttr(def) === null) return false;
  return Object.keys(def.richText ?? {}).every((k) => !k.includes('*'));
}

function heightOf(block: Block): number {
  let h = 0;
  for (const kid of block.inner ?? []) h = Math.max(h, 1 + heightOf(kid));
  return h;
}

function countOf(blocks: readonly Block[]): number {
  let n = 0;
  walk(blocks, () => {
    n += 1;
  });
  return n;
}

/** Blocks with fresh ids when any id is malformed, repeated, or already in the document. */
function withUsableIds(state: DocState, blocks: Block[]): Block[] {
  const seen = new Set<string>();
  let clash = false;
  walk(blocks, (b) => {
    if (clash) return false;
    if (!BLOCK_ID_RE.test(b.id) || seen.has(b.id) || state.byId[b.id] !== undefined) clash = true;
    seen.add(b.id);
    return undefined;
  });
  return clash ? cloneWithNewIds(blocks) : blocks;
}

type DocDraft = Draft<DocState>;

function draftAdd(draft: DocDraft, block: Block, parentId: string): void {
  const { inner, ...rest } = block;
  draft.byId[block.id] = rest as DocDraft['byId'][string];
  draft.parentOf[block.id] = parentId;
  if (inner !== undefined) {
    draft.children[block.id] = inner.map((k) => k.id);
    for (const kid of inner) draftAdd(draft, kid, block.id);
  }
}

/** Puts blocks into a parent's child list at `index` (clamped). */
function draftInsert(draft: DocDraft, parentId: string, index: number, blocks: readonly Block[]): void {
  const list = (draft.children[parentId] ??= []);
  const at = Math.max(0, Math.min(index, list.length));
  list.splice(at, 0, ...blocks.map((b) => b.id));
  for (const block of blocks) draftAdd(draft, block, parentId);
}

/** Removes a block and everything under it. */
function draftRemove(draft: DocDraft, id: string): void {
  const parent = draft.parentOf[id];
  if (parent !== undefined) {
    const list = draft.children[parent];
    if (list !== undefined) {
      const i = list.indexOf(id);
      if (i !== -1) list.splice(i, 1);
    }
  }
  const stack = [id];
  while (stack.length > 0) {
    const current = stack.pop() as string;
    const kids = draft.children[current];
    if (kids !== undefined) {
      stack.push(...kids);
      delete draft.children[current];
    }
    delete draft.byId[current];
    delete draft.parentOf[current];
  }
}

/** Takes blocks out of their parent's list but keeps their records (a move). */
function draftDetach(draft: DocDraft, ids: readonly string[]): void {
  for (const id of ids) {
    const parent = draft.parentOf[id];
    const list = parent === undefined ? undefined : draft.children[parent];
    if (list === undefined) continue;
    const i = list.indexOf(id);
    if (i !== -1) list.splice(i, 1);
  }
}

function draftAttach(draft: DocDraft, ids: readonly string[], parentId: string, index: number): void {
  const list = (draft.children[parentId] ??= []);
  const at = Math.max(0, Math.min(index, list.length));
  list.splice(at, 0, ...ids);
  for (const id of ids) draft.parentOf[id] = parentId;
}

interface InsertCheck {
  /** Blocks already in the document that move (their height comes from the store). */
  moving?: readonly string[];
  /** Blocks of the same parent that the action removes (they do not count against maxChildren). */
  removing?: readonly string[];
}

export function createActions(deps: ActionDeps): EditorActions {
  const { doc, history, registry } = deps;
  const state = () => doc.getState();

  const notify = (notice: Omit<EditorNotice, 'id'>) => deps.ui.getState().pushNotice(notice);

  const titleKey = (type: string | 'root'): string => (type === 'root' ? 'editor.notice.page' : (registry.get(type)?.title ?? type));

  const refuse = (reason: Refusal, blockType?: string, parentType?: string, extra: Record<string, number> = {}): ActionResult => {
    const keyVars: Record<string, string> = {};
    if (blockType !== undefined) keyVars['block'] = titleKey(blockType);
    if (parentType !== undefined) keyVars['parent'] = titleKey(parentType);
    if (reason !== 'not_found') {
      notify({ key: `editor.notice.${reason}`, keyVars, vars: extra, level: 'error' });
    }
    return { ok: false, reason };
  };

  /** Applies one change and records it as one history step. Returns false when nothing changed. */
  const commit = (recipe: (draft: DocDraft) => void, coalesce: string | null = null): boolean => {
    const before = state();
    const [next, patches, inverse] = produceWithPatches(before, recipe);
    if (patches.length === 0) return false;
    doc.setState({ ...next, dirty: true, rev: before.rev + 1 }, true);
    history.record(patches, inverse, coalesce);
    return true;
  };

  const parentTypeOf = (s: DocState, parentId: string): string | undefined =>
    parentId === 'root' ? 'root' : s.byId[parentId]?.type;

  // i18n-keys: editor.notice.not_allowed editor.notice.too_deep editor.notice.too_many_blocks
  // i18n-keys: editor.notice.max_children editor.notice.min_children editor.notice.inside_itself
  // i18n-keys: editor.notice.no_transform editor.notice.page
  /** Null when the blocks may go into the parent, else the refusal (with its notice). */
  const checkInsert = (s: DocState, parentId: string, blocks: readonly Block[], opts: InsertCheck = {}): ActionResult | null => {
    const parentType = parentTypeOf(s, parentId);
    if (parentType === undefined) return refuse('not_found');
    const first = blocks[0];
    if (!isContainerBlock(s, parentId)) return refuse('not_allowed', first?.type, parentType);
    const parentDef = parentType === 'root' ? undefined : registry.get(parentType);
    const slotDepth = getDepth(s, parentId) + 1;
    const moving = new Set(opts.moving ?? []);
    for (const block of blocks) {
      const height = moving.has(block.id) ? getSubtreeHeight(s, block.id) : heightOf(block);
      if (slotDepth + height > LIMITS.depth) return refuse('too_deep', block.type, parentType, { max: LIMITS.depth });
      const def = registry.get(block.type);
      if (def !== undefined) {
        if (!registry.canInsert(parentType, block.type, slotDepth + height)) return refuse('not_allowed', block.type, parentType);
      } else {
        // An unknown type (inactive plugin) may be moved where any block may go, never inserted.
        const open =
          parentType === 'root' ||
          (parentDef?.container !== undefined &&
            parentDef.container.allowedChildren === undefined &&
            !(parentDef.container.deniedChildren ?? []).includes(block.type));
        if (!moving.has(block.id) || !open) return refuse('not_allowed', block.type, parentType);
      }
      if (!moving.has(block.id)) {
        let bad: Block | null = null;
        let badParent = '';
        walk(block.inner ?? [], (kid, info) => {
          if (bad !== null) return false;
          const p = info.parent ?? block;
          if (!registry.canInsert(p.type, kid.type, slotDepth + info.depth)) {
            bad = kid;
            badParent = p.type;
          }
          return undefined;
        });
        if (bad !== null) return refuse('not_allowed', (bad as Block).type, badParent);
      }
    }
    const max = parentDef?.container?.maxChildren;
    if (max !== undefined) {
      const kids = getChildren(s, parentId);
      const staying = kids.filter((k) => !moving.has(k) && !(opts.removing ?? []).includes(k)).length;
      if (staying + blocks.length > max) return refuse('max_children', first?.type, parentType, { max });
    }
    const added = blocks.filter((b) => !moving.has(b.id));
    if (added.length > 0) {
      const removed = (opts.removing ?? []).reduce((n, id) => n + getSubtreeIds(s, id).length, 0);
      if (blockCount(s) - removed + countOf(added) > LIMITS.blocks) {
        return refuse('too_many_blocks', undefined, undefined, { max: LIMITS.blocks });
      }
    }
    return null;
  };

  /** Null when every parent keeps its minChildren after `ids` leave it (`adding` blocks come back per parent). */
  const checkMinChildren = (s: DocState, ids: readonly string[], adding: Record<string, number> = {}): ActionResult | null => {
    const leaving = new Map<string, number>();
    for (const id of ids) {
      const parent = s.parentOf[id];
      if (parent !== undefined) leaving.set(parent, (leaving.get(parent) ?? 0) + 1);
    }
    for (const [parent, n] of leaving) {
      if (parent === 'root') continue;
      const type = s.byId[parent]?.type;
      const min = type === undefined ? undefined : registry.get(type)?.container?.minChildren;
      if (min !== undefined && getChildren(s, parent).length - n + (adding[parent] ?? 0) < min) {
        const leavingType = s.byId[ids[0] as string]?.type;
        return refuse('min_children', leavingType, type, { min });
      }
    }
    return null;
  };

  const textField = (type: string, attr: string, value: unknown) => {
    const field = registry.get(type)?.richText?.[attr];
    return { field, kind: fieldKind(field, value) };
  };

  const actions: EditorActions = {
    insertBlocks(blocks, at) {
      if (blocks.length === 0) return { ok: true, ids: [] };
      const s = state();
      const ready = withUsableIds(s, blocks);
      const refused = checkInsert(s, at.parentId, ready);
      if (refused) return refused;
      commit((d) => draftInsert(d, at.parentId, at.index, ready));
      return { ok: true, ids: ready.map((b) => b.id) };
    },

    removeBlocks(ids) {
      const s = state();
      const known = ids.filter((id) => s.byId[id] !== undefined);
      const outer = known.filter((id) => !known.some((other) => other !== id && isWithin(s, id, other)));
      if (outer.length === 0) return refuse('not_found');
      const refused = checkMinChildren(s, outer);
      if (refused) return refused;
      commit((d) => {
        for (const id of outer) draftRemove(d, id);
      });
      return { ok: true, ids: [] };
    },

    moveBlocks(ids, to) {
      const s = state();
      const moving = narrowToSiblings(s, ids);
      if (moving.length === 0) return refuse('not_found');
      if (to.parentId !== 'root' && moving.some((id) => isWithin(s, to.parentId, id))) {
        return refuse('inside_itself', s.byId[moving[0] as string]?.type);
      }
      const from = s.parentOf[moving[0] as string] as string;
      const blocks = moving.map((id) => s.byId[id] as Block);
      const refused = checkInsert(s, to.parentId, blocks, { moving });
      if (refused) return refused;
      if (from !== to.parentId) {
        const min = checkMinChildren(s, moving);
        if (min) return min;
      }
      const kids = getChildren(s, to.parentId);
      const before = from === to.parentId ? moving.filter((id) => kids.indexOf(id) < to.index).length : 0;
      const index = Math.max(0, Math.min(to.index, kids.length)) - before;
      commit((d) => {
        draftDetach(d, moving);
        draftAttach(d, moving, to.parentId, index);
      });
      return { ok: true, ids: moving };
    },

    duplicateBlocks(ids) {
      const s = state();
      const originals = narrowToSiblings(s, ids);
      const last = originals[originals.length - 1];
      if (last === undefined) return refuse('not_found');
      const parentId = s.parentOf[last] as string;
      const copies = cloneWithNewIds(originals.map((id) => toBlock(s, id) as Block));
      const refused = checkInsert(s, parentId, copies);
      if (refused) return refused;
      commit((d) => draftInsert(d, parentId, getIndex(s, last) + 1, copies));
      return { ok: true, ids: copies.map((b) => b.id) };
    },

    updateAttrs(id, patch, opts = {}) {
      const s = state();
      if (s.byId[id] === undefined) return refuse('not_found');
      commit((d) => {
        const attrs = (d.byId[id] as DocDraft['byId'][string]).attrs as Record<string, unknown>;
        for (const [key, value] of Object.entries(patch)) {
          if (value === undefined) delete attrs[key];
          else attrs[key] = value;
        }
      }, opts.coalesce ?? null);
      return { ok: true, ids: [id] };
    },

    replaceBlocks(ids, blocks) {
      const s = state();
      const old = narrowToSiblings(s, ids);
      const first = old[0];
      if (first === undefined) return refuse('not_found');
      const parentId = s.parentOf[first] as string;
      const index = getIndex(s, first);
      const ready = withUsableIds({ ...s, byId: omitIds(s, old) }, blocks);
      const refused = checkInsert(s, parentId, ready, { removing: old });
      if (refused) return refused;
      const min = checkMinChildren(s, old, { [parentId]: ready.length });
      if (min) return min;
      commit((d) => {
        for (const id of old) draftRemove(d, id);
        draftInsert(d, parentId, index, ready);
      });
      return { ok: true, ids: ready.map((b) => b.id) };
    },

    transform(ids, to) {
      const s = state();
      const sources = narrowToSiblings(s, ids);
      const first = sources[0];
      if (first === undefined) return refuse('not_found');
      const parentId = s.parentOf[first] as string;
      const results: Block[] = [];
      for (const id of sources) {
        const block = toBlock(s, id) as Block;
        const rule = registry.get(block.type)?.transforms?.find((t) => t.to === to);
        if (rule === undefined) return refuse('no_transform', block.type);
        results.push(...rule.convert(block));
      }
      const ready = withUsableIds({ ...s, byId: omitIds(s, sources) }, results);
      const refused = checkInsert(s, parentId, ready, { removing: sources });
      if (refused) return refused;
      const index = getIndex(s, first);
      commit((d) => {
        for (const id of sources) draftRemove(d, id);
        draftInsert(d, parentId, index, ready);
      });
      return { ok: true, ids: ready.map((b) => b.id) };
    },

    group(ids, type) {
      const s = state();
      const members = narrowToSiblings(s, ids);
      const first = members[0];
      if (first === undefined) return refuse('not_found');
      const def = registry.get(type);
      if (def?.container === undefined) return refuse('not_allowed', type);
      const parentId = s.parentOf[first] as string;
      const kids = members.map((id) => toBlock(s, id) as Block);
      const wrapper = createBlock(registry, type, {}, kids);
      const refused = checkInsert(s, parentId, [wrapper], { removing: members });
      if (refused) return refused;
      const index = getIndex(s, first);
      commit((d) => {
        draftDetach(d, members);
        const { inner: _inner, ...rest } = wrapper;
        d.byId[wrapper.id] = rest as DocDraft['byId'][string];
        d.children[wrapper.id] = [];
        draftAttach(d, [wrapper.id], parentId, index);
        draftAttach(d, members, wrapper.id, 0);
      });
      return { ok: true, ids: [wrapper.id] };
    },

    ungroup(id) {
      const s = state();
      const block = s.byId[id];
      const parentId = s.parentOf[id];
      if (block === undefined || parentId === undefined || !isContainerBlock(s, id)) return refuse('not_found');
      const kids = [...getChildren(s, id)];
      const records = kids.map((k) => s.byId[k] as Block);
      const refused = checkInsert(s, parentId, records, { moving: kids, removing: [id] });
      if (refused) return refused;
      const index = getIndex(s, id);
      commit((d) => {
        draftDetach(d, kids);
        draftRemove(d, id);
        draftAttach(d, kids, parentId, index);
      });
      return { ok: true, ids: kids };
    },

    splitText(id, attr, at) {
      const s = state();
      const block = s.byId[id];
      const parentId = s.parentOf[id];
      if (block === undefined || parentId === undefined) return refuse('not_found');
      const value = block.attrs[attr];
      const { kind } = textField(block.type, attr, value);
      const index = getIndex(s, id);
      const paragraph = (text: Inline = []) => createBlock(registry, PARAGRAPH, { text });
      const caretIn = (p: Block, target: CaretTarget = 'start') => ({ id: p.id, attr: 'text', target });

      if (kind === 'inline') {
        const inline = fieldValue('inline', value);
        const len = inlineLength(inline);
        const pos = Math.max(0, Math.min(Math.trunc(at), len));
        if (!SPLITTING.has(block.type)) {
          const p = paragraph();
          const refused = checkInsert(s, parentId, [p]);
          if (refused) return refused;
          commit((d) => draftInsert(d, parentId, index + 1, [p]));
          return { ok: true, ids: [p.id], caret: caretIn(p) };
        }
        if (pos === 0 && len > 0) {
          const p = paragraph();
          const refused = checkInsert(s, parentId, [p]);
          if (refused) return refused;
          commit((d) => draftInsert(d, parentId, index, [p]));
          return { ok: true, ids: [p.id], caret: { id, attr, target: 'start' } };
        }
        const p = paragraph(sliceInline(inline, pos));
        const refused = checkInsert(s, parentId, [p]);
        if (refused) return refused;
        commit((d) => {
          ((d.byId[id] as DocDraft['byId'][string]).attrs as Record<string, unknown>)[attr] = sliceInline(inline, 0, pos);
          draftInsert(d, parentId, index + 1, [p]);
        });
        return { ok: true, ids: [p.id], caret: caretIn(p) };
      }

      // list and paragraphs: the field ends at the empty item `at`, which is dropped.
      const parts =
        kind === 'list'
          ? splitList(fieldValue('list', value), at)
          : splitParagraphs(fieldValue('paragraphs', value), at);
      if (parts === null || !emptyAt(kind, value, at)) return refuse('not_found');
      const p = paragraph();
      const others = Object.entries(registry.get(block.type)?.richText ?? {}).filter(([key]) => key !== attr);
      const othersEmpty = others.every(([key, f]) => isEmptyValue(f.kind, block.attrs[key]));
      if (parts.before === null && parts.after === null && !othersEmpty) {
        // An empty body with a citation: the block stays, the paragraph follows it.
        const refused = checkInsert(s, parentId, [p]);
        if (refused) return refused;
        commit((d) => draftInsert(d, parentId, index + 1, [p]));
        return { ok: true, ids: [p.id], caret: caretIn(p) };
      }
      const tail = parts.after === null ? null : createBlock(registry, block.type, { ...block.attrs, [attr]: parts.after });
      if (tail !== null && kind === 'paragraphs' && parts.before !== null) {
        // The second half of a quote starts without the citation, which stays with the first half.
        for (const [key, f] of others) tail.attrs[key] = f.kind === 'inline' ? [] : tail.attrs[key];
      }
      const inserted = tail === null ? [p] : [p, tail];
      if (parts.before === null) {
        // Nothing before the split: the paragraph takes the block's place, the rest follows.
        const refused = checkInsert(s, parentId, inserted, { removing: [id] });
        if (refused) return refused;
        commit((d) => {
          draftRemove(d, id);
          draftInsert(d, parentId, index, inserted);
        });
        return { ok: true, ids: [p.id], caret: caretIn(p) };
      }
      const refused = checkInsert(s, parentId, inserted);
      if (refused) return refused;
      const before = parts.before;
      commit((d) => {
        ((d.byId[id] as DocDraft['byId'][string]).attrs as Record<string, unknown>)[attr] = before;
        draftInsert(d, parentId, index + 1, inserted);
      });
      return { ok: true, ids: [p.id], caret: caretIn(p) };
    },

    mergeWithPrevious(id) {
      const s = state();
      const block = s.byId[id];
      const parentId = s.parentOf[id];
      if (block === undefined || parentId === undefined) return refuse('not_found');
      const def = registry.get(block.type);
      const attr = mainTextAttr(def);
      if (!isTextBlock(def) || attr === null) return { ok: false, reason: 'not_allowed' };
      const prevId = previousSibling(s, id);
      if (prevId === null) return { ok: false, reason: 'not_found' };
      const prev = s.byId[prevId] as Block;
      const prevDef = registry.get(prev.type);
      const prevAttr = mainTextAttr(prevDef);
      const prevIsText = isTextBlock(prevDef) && prevAttr !== null;
      const allEmpty = Object.entries(def?.richText ?? {}).every(([key, f]) => isEmptyValue(f.kind, block.attrs[key]));

      if (allEmpty) {
        const refused = checkMinChildren(s, [id]);
        if (refused) return refused;
        commit((d) => draftRemove(d, id));
        return prevIsText
          ? { ok: true, ids: [], caret: { id: prevId, attr: prevAttr as string, target: 'end' } }
          : { ok: true, ids: [], select: [prevId] };
      }
      if (!prevIsText || prevAttr === null) return { ok: true, ids: [], select: [prevId] };

      const kind = fieldKind(def?.richText?.[attr], block.attrs[attr]);
      const prevField = prevDef?.richText?.[prevAttr];
      const prevKind: RichTextKind = fieldKind(prevField, prev.attrs[prevAttr]);
      const { first, rest } = takeFirstLine(kind, block.attrs[attr]);
      const moved = filterInlineMarks(first, prevField?.marks);
      const joined = appendToField(prevKind, prev.attrs[prevAttr], moved);
      commit((d) => {
        ((d.byId[prevId] as DocDraft['byId'][string]).attrs as Record<string, unknown>)[prevAttr] = joined;
        if (rest === null) draftRemove(d, id);
        else ((d.byId[id] as DocDraft['byId'][string]).attrs as Record<string, unknown>)[attr] = rest;
      });
      return { ok: true, ids: [], caret: { id: prevId, attr: prevAttr, target: { fromEnd: inlineLength(moved) } } };
    },

    setColumnsCount(id, n) {
      const s = state();
      const block = s.byId[id];
      if (block === undefined || !isContainerBlock(s, id)) return refuse('not_found');
      const def = registry.get(block.type);
      const min = def?.container?.minChildren ?? 2;
      const max = def?.container?.maxChildren ?? 4;
      const count = Math.max(min, Math.min(max, Math.trunc(n)));
      const columns = [...getChildren(s, id)];
      if (count === columns.length) return { ok: true, ids: [] };
      const ratiosBefore = Array.isArray(block.attrs['ratios']) ? (block.attrs['ratios'] as number[]) : columns.map(() => 1);
      const ratios = Array.from({ length: count }, (_, i) => ratiosBefore[i] ?? 1);
      if (count > columns.length) {
        const added = Array.from({ length: count - columns.length }, () => createBlock(registry, 'core/column'));
        const refused = checkInsert(s, id, added);
        if (refused) return refused;
        commit((d) => {
          ((d.byId[id] as DocDraft['byId'][string]).attrs as Record<string, unknown>)['ratios'] = ratios;
          draftInsert(d, id, columns.length, added);
        });
        return { ok: true, ids: added.map((b) => b.id) };
      }
      const keep = columns.slice(0, count);
      const drop = columns.slice(count);
      const target = keep[keep.length - 1] as string;
      const orphans = drop.flatMap((c) => [...getChildren(s, c)]);
      const refused = checkInsert(s, target, orphans.map((k) => s.byId[k] as Block), { moving: orphans });
      if (refused) return refused;
      commit((d) => {
        ((d.byId[id] as DocDraft['byId'][string]).attrs as Record<string, unknown>)['ratios'] = ratios;
        draftDetach(d, orphans);
        draftAttach(d, orphans, target, Number.MAX_SAFE_INTEGER);
        for (const c of drop) draftRemove(d, c);
      });
      return { ok: true, ids: orphans };
    },

    setFields(patch, opts = {}) {
      commit((d) => {
        for (const [key, value] of Object.entries(patch)) {
          if (value !== undefined) (d.fields as Record<string, unknown>)[key] = value;
        }
      }, opts.coalesce ?? null);
      return { ok: true, ids: [] };
    },

    applyTemplate(template, mode) {
      const s = state();
      const blocks = cloneWithNewIds(template.blocks);
      if (mode === 'append') {
        if (blockCount(s) + countOf(blocks) > LIMITS.blocks) {
          return refuse('too_many_blocks', undefined, undefined, { max: LIMITS.blocks });
        }
        commit((d) => draftInsert(d, 'root', getChildren(s, 'root').length, blocks));
        return { ok: true, ids: blocks.map((b) => b.id) };
      }
      replaceAll(blocks);
      return { ok: true, ids: blocks.map((b) => b.id) };
    },

    replaceDocument(next) {
      replaceAll(next.blocks);
      return { ok: true, ids: next.blocks.map((b) => b.id) };
    },
  };

  function replaceAll(blocks: readonly Block[]): void {
    const n = normalize(blocks);
    commit((d) => {
      d.byId = n.byId as DocDraft['byId'];
      d.children = n.children as DocDraft['children'];
      d.parentOf = n.parentOf as DocDraft['parentOf'];
    });
  }

  return actions;
}

function omitIds(s: DocState, ids: readonly string[]): DocState['byId'] {
  const gone = new Set(ids.flatMap((id) => getSubtreeIds(s, id)));
  const out: DocState['byId'] = {};
  for (const [id, rec] of Object.entries(s.byId)) if (!gone.has(id)) out[id] = rec;
  return out;
}

/** True when the top-level item or paragraph `at` holds no text and (for a list) no nested items. */
function emptyAt(kind: RichTextKind, value: unknown, at: number): boolean {
  const i = Math.trunc(at);
  if (kind === 'list') {
    const item = fieldValue('list', value).content[i];
    return item !== undefined && item.content.length === 1 && inlineLength(item.content[0].content) === 0;
  }
  const para = fieldValue('paragraphs', value)[i];
  return para !== undefined && inlineLength(para.content) === 0;
}

function splitList(list: ListJSON, at: number): { before: ListJSON | null; after: ListJSON | null } | null {
  const i = Math.trunc(at);
  if (i < 0 || i >= list.content.length) return null;
  const head = list.content.slice(0, i);
  const tail = list.content.slice(i + 1);
  const { attrs: _attrs, ...rest } = list;
  return {
    before: head.length > 0 ? { ...list, content: head } : null,
    after: tail.length > 0 ? { ...rest, content: tail } : null,
  };
}

function splitParagraphs(paras: Paragraphs, at: number): { before: Paragraphs | null; after: Paragraphs | null } | null {
  const i = Math.trunc(at);
  if (i < 0 || i >= paras.length) return null;
  const head = paras.slice(0, i);
  const tail = paras.slice(i + 1);
  return { before: head.length > 0 ? head : null, after: tail.length > 0 ? tail : null };
}

