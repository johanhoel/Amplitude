// The block toolbar's actions (PLAN 12.8, 12.14): each is one undo step and leaves a sensible selection.
import { describe, expect, it } from 'vitest';
import {
  actedIds,
  canGroup,
  canMoveBy,
  canUngroup,
  clipboardData,
  duplicate,
  group,
  insertNextTo,
  moveBy,
  remove,
  selectParent,
  transform,
  transformTargets,
  ungroup,
} from '../../../src/editor/toolbar/block-actions';
import { bid, columns, group as groupBlock, heading, image, makeEditor, para, plain } from '../store/fixtures';

const P1 = bid('p1');
const P2 = bid('p2');
const P3 = bid('p3');
const G1 = bid('g1');
const C1 = bid('c1');

function setup() {
  return makeEditor([para(P1, 'One'), para(P2, 'Two'), para(P3, 'Three')]);
}

const rootIds = (h: ReturnType<typeof makeEditor>) => h.s().children['root'] ?? [];
const undoCount = (h: ReturnType<typeof makeEditor>) => h.editor.history.counts.getState().undo;

describe('moveBy', () => {
  it('moves a block down and back up, one undo step each', () => {
    const h = setup();
    expect(canMoveBy(h.editor, [P1], -1)).toBe(false);
    expect(canMoveBy(h.editor, [P1], 1)).toBe(true);
    expect(moveBy(h.editor, [P1], 1).ok).toBe(true);
    expect(rootIds(h)).toEqual([P2, P1, P3]);
    expect(h.ui().selection).toMatchObject({ kind: 'blocks', ids: [P1], anchor: P1 });
    expect(undoCount(h)).toBe(1);
    h.editor.undo();
    expect(rootIds(h)).toEqual([P1, P2, P3]);
  });

  it('moves a run of selected siblings together', () => {
    const h = setup();
    expect(moveBy(h.editor, [P2, P3], -1).ok).toBe(true);
    expect(rootIds(h)).toEqual([P2, P3, P1]);
    expect(canMoveBy(h.editor, [P2, P3], -1)).toBe(false);
    expect(moveBy(h.editor, [P2, P3], -1).ok).toBe(false);
  });
});

describe('actedIds', () => {
  it('acts on the selection that holds the block, else on the block alone', () => {
    const h = setup();
    h.ui().selectBlocks([P1, P2], { anchor: P1 });
    expect(actedIds(h.editor, P2)).toEqual([P1, P2]);
    expect(actedIds(h.editor, P3)).toEqual([P3]);
  });
});

describe('insert, duplicate and remove', () => {
  it('inserts a paragraph before or after and starts typing in it', () => {
    const h = setup();
    const before = insertNextTo(h.editor, [P2], 'before');
    expect(before).not.toBeNull();
    expect(rootIds(h)).toEqual([P1, before, P2, P3]);
    expect(h.ui().selection).toEqual({ kind: 'text', id: before, attr: 'text' });
    const after = insertNextTo(h.editor, [P3], 'after');
    expect(rootIds(h)[4]).toBe(after);
    h.editor.undo();
    h.editor.undo();
    expect(rootIds(h)).toEqual([P1, P2, P3]);
  });

  it('duplicates after the originals and selects the copies', () => {
    const h = setup();
    const r = duplicate(h.editor, [P1, P2]);
    expect(r.ok).toBe(true);
    const ids = rootIds(h);
    expect(ids).toHaveLength(5);
    expect(ids.slice(0, 2)).toEqual([P1, P2]);
    expect(plain(h.s().byId[ids[2] as string]?.attrs['text'])).toBe('One');
    expect(h.ui().selection).toMatchObject({ kind: 'blocks', ids: [ids[2], ids[3]] });
    expect(undoCount(h)).toBe(1);
    h.editor.undo();
    expect(rootIds(h)).toEqual([P1, P2, P3]);
  });

  it('removes and selects a neighbor; undo brings the block back', () => {
    const h = setup();
    remove(h.editor, [P2]);
    expect(rootIds(h)).toEqual([P1, P3]);
    expect(h.ui().selection.kind).not.toBe('none');
    h.editor.undo();
    expect(rootIds(h)).toEqual([P1, P2, P3]);
  });
});

describe('group and ungroup', () => {
  it('wraps siblings in a group and unwraps them again, one step each', () => {
    const h = setup();
    expect(canGroup(h.editor)).toBe(true);
    const r = group(h.editor, [P1, P2]);
    expect(r.ok).toBe(true);
    const groupId = rootIds(h)[0] as string;
    expect(h.s().byId[groupId]?.type).toBe('core/group');
    expect(h.s().children[groupId]).toEqual([P1, P2]);
    expect(canUngroup(h.editor, groupId)).toBe(true);
    expect(ungroup(h.editor, groupId).ok).toBe(true);
    expect(rootIds(h)).toEqual([P1, P2, P3]);
    h.editor.undo();
    expect(rootIds(h)).toEqual([groupId, P3]);
    h.editor.undo();
    expect(rootIds(h)).toEqual([P1, P2, P3]);
  });

  it('never offers to ungroup columns, a leaf or an empty group', () => {
    const h = makeEditor([columns(C1, [[para(P1, 'a')], [para(P2, 'b')]]), groupBlock(G1, []), para(P3)]);
    expect(canUngroup(h.editor, C1)).toBe(false);
    expect(canUngroup(h.editor, G1)).toBe(false);
    expect(canUngroup(h.editor, P3)).toBe(false);
  });
});

describe('transform', () => {
  it('lists the shared targets and turns a paragraph into a heading in one step', () => {
    const h = setup();
    expect(transformTargets(h.editor, [P1])).toEqual(['core/heading']);
    expect(transformTargets(h.editor, [P1, P2])).toEqual(['core/heading']);
    expect(transform(h.editor, [P1], 'core/heading').ok).toBe(true);
    expect(h.s().byId[P1]?.type).toBe('core/heading');
    expect(plain(h.s().byId[P1]?.attrs['text'])).toBe('One');
    h.editor.undo();
    expect(h.s().byId[P1]?.type).toBe('core/paragraph');
  });

  it('has no targets for a mixed selection without a common one', () => {
    const h = makeEditor([para(P1, 'a'), image(P2)]);
    expect(transformTargets(h.editor, [P1, P2])).toEqual([]);
  });
});

describe('selectParent and copy', () => {
  it('selects the parent container', () => {
    const h = makeEditor([groupBlock(G1, [para(P1, 'inside')])]);
    selectParent(h.editor, P1);
    expect(h.ui().selection).toMatchObject({ kind: 'blocks', ids: [G1] });
  });

  it('puts the blocks on the clipboard as JSON in HTML and as plain text', () => {
    const h = makeEditor([heading(P1, 'Title', 2), para(P2, 'Body text')]);
    const data = clipboardData(h.editor, [P1, P2]);
    expect(data.text).toContain('Title');
    expect(data.text).toContain('Body text');
    expect(data.html).toContain('data-folio-blocks');
    expect(data.html).toContain('<h2>');
    const blocks = JSON.parse(data.json) as { type: string }[];
    expect(blocks.map((b) => b.type)).toEqual(['core/heading', 'core/paragraph']);
  });
});
