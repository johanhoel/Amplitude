// "Move to" (PLAN 12.8): the containers and positions a selection may move to, by the registry's rules.
import { describe, expect, it } from 'vitest';
import { moveTargets } from '../../../src/editor/toolbar/move-targets';
import { bid, columns, group, makeEditor, para } from '../store/fixtures';

const P1 = bid('p1');
const P2 = bid('p2');
const P3 = bid('p3');
const G1 = bid('g1');
const C1 = bid('c1');

describe('moveTargets', () => {
  it('lists the page and every container, without the positions that change nothing', () => {
    const h = makeEditor([para(P1, 'a'), para(P2, 'b'), group(G1, [para(P3, 'c')])]);
    const targets = moveTargets(h.s(), h.editor.registry, [P1]);
    expect(targets[0]).toEqual({ parentId: 'root', positions: [2, 3] });
    expect(targets.find((t) => t.parentId === G1)).toEqual({ parentId: G1, positions: [0, 1] });
  });

  it('leaves out the moved container itself and everything inside it', () => {
    const h = makeEditor([para(P1, 'a'), group(G1, [para(P3, 'c')])]);
    const targets = moveTargets(h.s(), h.editor.registry, [G1]);
    expect(targets.map((t) => t.parentId)).toEqual(['root']);
    expect(targets[0]?.positions).toEqual([0]);
  });

  it('offers columns only through their column blocks', () => {
    const h = makeEditor([para(P1, 'a'), columns(C1, [[para(P2, 'b')], []])]);
    const ids = moveTargets(h.s(), h.editor.registry, [P1]).map((t) => t.parentId);
    expect(ids).not.toContain(C1);
    const cols = h.s().children[C1] ?? [];
    expect(ids).toEqual(expect.arrayContaining(['root', ...cols]));
  });

  it('keeps a column inside its columns block and above the minimum', () => {
    const h = makeEditor([columns(C1, [[], []])]);
    const [first] = h.s().children[C1] ?? [];
    // Two columns is the minimum: moving one out would leave one, and a column cannot go anywhere else.
    expect(moveTargets(h.s(), h.editor.registry, [first as string]).filter((t) => t.parentId !== C1)).toEqual([]);
    const inside = moveTargets(h.s(), h.editor.registry, [first as string]).find((t) => t.parentId === C1);
    expect(inside?.positions).toEqual([2]);
  });
});
