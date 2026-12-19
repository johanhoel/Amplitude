// History: coalescing, the 200-step limit, one-entry transactions and the selection after undo (PLAN 12.3, 12.14).
import { describe, expect, it } from 'vitest';
import { COALESCE_MS, HISTORY_LIMIT, createHistory, nearestRemaining, normalizedState, toDoc } from '../../../src/editor/store';
import { bid, group, makeEditor, para, plain, text } from './fixtures';

const P1 = bid('p1');
const P2 = bid('p2');
const P3 = bid('p3');
const G1 = bid('g1');

function typeInto(m: ReturnType<typeof makeEditor>, id: string, s: string, gap = 50) {
  for (let i = 1; i <= s.length; i++) {
    m.a.updateAttrs(id, { text: text(s.slice(0, i)) }, { coalesce: `text:${id}:text` });
    m.clock.advance(gap);
  }
}

describe('coalescing', () => {
  it('merges a burst of typing into one undo step', () => {
    const m = makeEditor([para(P1)]);
    typeInto(m, P1, 'Hello');
    expect(m.editor.history.counts.getState()).toEqual({ undo: 1, redo: 0 });
    m.editor.undo();
    expect(plain(m.s().byId[P1]?.attrs['text'])).toBe('');
  });

  it('keeps a long burst at two patches', () => {
    const m = makeEditor([para(P1)]);
    typeInto(m, P1, 'a long sentence typed key by key');
    m.editor.undo();
    const entry = m.editor.history.redo();
    expect(entry?.patches).toHaveLength(1);
    expect(entry?.inverse).toHaveLength(1);
  });

  it('starts a new step after a pause of a second', () => {
    const m = makeEditor([para(P1)]);
    typeInto(m, P1, 'Hello');
    m.clock.advance(COALESCE_MS);
    m.a.updateAttrs(P1, { text: text('Hello!') }, { coalesce: `text:${P1}:text` });
    expect(m.editor.history.counts.getState().undo).toBe(2);
    m.editor.undo();
    expect(plain(m.s().byId[P1]?.attrs['text'])).toBe('Hello');
  });

  it('starts a new step for another field and after any other action', () => {
    const m = makeEditor([para(P1), para(P2)]);
    typeInto(m, P1, 'ab');
    typeInto(m, P2, 'cd');
    m.a.moveBlocks([P2], { parentId: 'root', index: 0 });
    typeInto(m, P2, 'cde');
    expect(m.editor.history.counts.getState().undo).toBe(4);
  });

  it('does not merge typing into a step that was undone and redone', () => {
    const m = makeEditor([para(P1)]);
    typeInto(m, P1, 'ab');
    m.editor.undo();
    m.editor.redo();
    typeInto(m, P1, 'abc');
    expect(m.editor.history.counts.getState().undo).toBe(2);
  });

  it('a new action clears the redo stack', () => {
    const m = makeEditor([para(P1)]);
    typeInto(m, P1, 'x');
    m.editor.undo();
    expect(m.editor.history.canRedo()).toBe(true);
    m.a.insertBlocks([para(P2)], { parentId: 'root', index: 1 });
    expect(m.editor.history.canRedo()).toBe(false);
  });
});

describe('limits and transactions', () => {
  it(`keeps the last ${HISTORY_LIMIT} steps`, () => {
    const h = createHistory();
    for (let i = 0; i < HISTORY_LIMIT + 20; i++) {
      h.record([{ op: 'replace', path: ['x'], value: i }], [{ op: 'replace', path: ['x'], value: i - 1 }]);
    }
    expect(h.counts.getState().undo).toBe(HISTORY_LIMIT);
  });

  it('records a transaction as one entry', () => {
    const m = makeEditor([para(P1, 'a')]);
    m.editor.transaction(() => {
      m.a.insertBlocks([para(P2, 'b')], { parentId: 'root', index: 1 });
      m.a.updateAttrs(P1, { text: text('changed') }, { coalesce: `text:${P1}:text` });
      m.a.moveBlocks([P2], { parentId: 'root', index: 0 });
    });
    expect(m.editor.history.counts.getState().undo).toBe(1);
    m.editor.undo();
    expect(m.s().children.root).toEqual([P1]);
    expect(plain(m.s().byId[P1]?.attrs['text'])).toBe('a');
    m.editor.redo();
    expect(m.s().children.root).toEqual([P2, P1]);
  });

  it('rolls a transaction back when it throws', () => {
    const m = makeEditor([para(P1, 'a')]);
    expect(() =>
      m.editor.transaction(() => {
        m.a.insertBlocks([para(P2, 'b')], { parentId: 'root', index: 1 });
        throw new Error('stop');
      }),
    ).toThrow('stop');
    expect(m.s().children.root).toEqual([P1]);
    expect(m.editor.history.canUndo()).toBe(false);
  });

  it('nested transactions still make one entry, and undo waits for the outer one', () => {
    const m = makeEditor([para(P1, 'a')]);
    m.editor.transaction(() => {
      m.editor.transaction(() => m.a.insertBlocks([para(P2)], { parentId: 'root', index: 1 }));
      expect(m.editor.undo()).toBe(false);
      m.a.removeBlocks([P1]);
    });
    expect(m.editor.history.counts.getState().undo).toBe(1);
  });
});

describe('state around the history', () => {
  it('keeps text editing open when undo changes the field being edited', () => {
    const m = makeEditor([para(P1)]);
    m.ui().startTextEditing(P1, 'text');
    typeInto(m, P1, 'abc');
    m.editor.undo();
    expect(m.ui().editingText).toEqual({ id: P1, attr: 'text' });
  });

  it('puts the caret back in the paragraph when undo removes the one being typed in', () => {
    const m = makeEditor([para(P1, 'Hello world')]);
    const r = m.a.splitText(P1, 'text', 5);
    if (!r.ok || !r.caret) throw new Error('split failed');
    m.ui().startTextEditing(r.caret.id, r.caret.attr, r.caret.target);
    m.editor.undo();
    expect(m.ui().editingText).toEqual({ id: P1, attr: 'text' });
  });

  it('forgets the selection of removed blocks', () => {
    const m = makeEditor([para(P1), para(P2)]);
    m.ui().selectBlocks([P1, P2]);
    m.a.removeBlocks([P2]);
    expect(m.ui().selection).toEqual({ kind: 'blocks', ids: [P1], anchor: P1 });
  });

  it('memoizes toDoc by revision and rebuilds after a change', () => {
    const m = makeEditor([para(P1, 'a')]);
    const first = toDoc(m.s());
    expect(toDoc(m.s())).toBe(first);
    m.a.updateAttrs(P1, { text: text('b') });
    expect(toDoc(m.s())).not.toBe(first);
    expect(m.s().rev).toBe(1);
  });

  it('load replaces the document and clears the history', () => {
    const m = makeEditor([para(P1, 'a')]);
    m.a.removeBlocks([P1]);
    m.editor.load({ doc: { v: 1, blocks: [para(P2, 'b')] }, postId: 9, version: 4 });
    expect(m.editor.history.canUndo()).toBe(false);
    expect(m.s()).toMatchObject({ postId: 9, version: 4, dirty: false, rev: 0 });
    expect(m.s().children.root).toEqual([P2]);
  });

  it('meta setters change the save fields without a history step', () => {
    const m = makeEditor([para(P1, 'a')]);
    m.a.updateAttrs(P1, { text: text('b') });
    m.editor.meta.markSaved(5, 1234);
    expect(m.s()).toMatchObject({ version: 5, savedAt: 1234, dirty: false });
    expect(m.editor.history.counts.getState().undo).toBe(1);
  });
});

describe('focus after an undo or redo that removes the focused block (12.3)', () => {
  /** Inserts a paragraph and types in it, as the + button or Enter at the end of a block does. */
  function insertAndType(m: ReturnType<typeof makeEditor>, parentId: string, index: number): string {
    const r = m.a.insertBlocks([para(bid('new'))], { parentId, index });
    if (!r.ok) throw new Error('insert failed');
    const id = r.ids[0] as string;
    m.ui().startTextEditing(id, 'text');
    return id;
  }

  it('goes to the block before the one an undo removed', () => {
    const m = makeEditor([para(P1, 'One'), para(P2, 'Two')]);
    insertAndType(m, 'root', 1);
    m.editor.undo();
    expect(m.s().children.root).toEqual([P1, P2]);
    expect(m.ui().selection).toEqual({ kind: 'blocks', ids: [P1], anchor: P1 });
    expect(m.ui().focusRequest?.id).toBe(P1);
    expect(m.ui().editingText).toBeNull();
  });

  it('goes to the block after it when it was the first, and to its container when it was alone there', () => {
    const first = makeEditor([para(P1, 'One')]);
    insertAndType(first, 'root', 0);
    first.editor.undo();
    expect(first.ui().focusRequest?.id).toBe(P1);

    const inside = makeEditor([para(P1, 'One'), group(G1, [])]);
    insertAndType(inside, G1, 0);
    inside.editor.undo();
    expect(inside.ui().selection).toMatchObject({ kind: 'blocks', ids: [G1] });
    expect(inside.ui().focusRequest?.id).toBe(G1);
  });

  it('goes to the page add-block button when the page is empty again', () => {
    const m = makeEditor([]);
    insertAndType(m, 'root', 0);
    expect(m.ui().appenderFocusRequest).toBeNull();
    m.editor.undo();
    expect(m.s().children.root).toEqual([]);
    expect(m.ui().selection).toEqual({ kind: 'none' });
    expect(m.ui().appenderFocusRequest).not.toBeNull();
    // Redo brings the paragraph back and selects it.
    m.editor.redo();
    expect(m.s().children.root).toHaveLength(1);
    expect(m.ui().selection.kind).toBe('blocks');
  });

  it('works the same for a redo that removes the selected block', () => {
    const m = makeEditor([para(P1, 'One'), para(P2, 'Two'), para(P3, 'Three')]);
    m.a.removeBlocks([P2]);
    m.editor.undo();
    expect(m.ui().selection).toMatchObject({ kind: 'blocks', ids: [P2] });
    m.editor.redo();
    expect(m.s().children.root).toEqual([P1, P3]);
    expect(m.ui().selection).toMatchObject({ kind: 'blocks', ids: [P1] });
    expect(m.ui().focusRequest?.id).toBe(P1);
  });

  it('keeps selecting the touched container when the removed block did not have focus', () => {
    const m = makeEditor([para(P1, 'One'), group(G1, [])]);
    const r = m.a.insertBlocks([para(P2, 'Two')], { parentId: G1, index: 0 });
    expect(r.ok).toBe(true);
    m.ui().selectBlocks([P1]);
    m.editor.undo();
    expect(m.ui().selection).toMatchObject({ kind: 'blocks', ids: [G1] });
  });

  it('looks one level up when the parent went too', () => {
    const before = normalizedState([para(P1, 'One'), group(G1, [para(P2, 'Two'), para(P3, 'Three')])]);
    const after = normalizedState([para(P1, 'One')]);
    expect(nearestRemaining(before, after, P3)).toBe(P1);
    expect(nearestRemaining(before, normalizedState([]), P3)).toBeNull();
    expect(nearestRemaining(before, normalizedState([group(G1, [para(P2, 'Two')])]), P3)).toBe(P2);
  });
});

