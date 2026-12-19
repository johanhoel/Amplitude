// resolveSlot, checkSlot, pickSlot and listSlots (PLAN 12.7, 12.14): the slot under the pointer from the
// children's rects, and the rules that refuse a slot.
import type { Block } from '@folio/shared/schema';
import { describe, expect, it } from 'vitest';
import { EDGE_ZONE, inListEdgeZone, pickSlot } from '../../../src/editor/dnd/collision';
import {
  checkSlot,
  containerAxis,
  heightOf,
  listSlots,
  locateSlot,
  positionAfterDrop,
  resolveSlot,
  type Dragged,
  type Point,
  type Rect,
  type SlotEnv,
} from '../../../src/editor/dnd/slots';
import { bid, columns, group, makeEditor, para } from '../store/fixtures';

const P1 = bid('p1');
const P2 = bid('p2');
const P3 = bid('p3');
const P4 = bid('p4');
const G1 = bid('g1');
const G2 = bid('g2');
const C1 = bid('c1');
const C2 = bid('c2');
const NEW = bid('new');

const box = (left: number, top: number, right: number, bottom: number): Rect => ({ left, top, right, bottom });
const at = (x: number, y: number): Point => ({ x, y });
const insert = (...blocks: Block[]): Dragged => ({ kind: 'insert', blocks });
const move = (...ids: string[]): Dragged => ({ kind: 'move', ids });

function envOf(h: ReturnType<typeof makeEditor>, rects: Record<string, Rect>, rtl = false): SlotEnv {
  const rules = { state: h.s(), registry: h.editor.registry };
  return { ...rules, rect: (id) => rects[id], orientation: (id) => containerAxis(rules, id), rtl };
}

/** A group laid out in a row (horizontal) or a grid (horizontal, wrapping). */
function rowGroup(id: string, inner: Block[], layout: 'row' | 'grid' = 'row'): Block {
  return { ...group(id, inner), attrs: { layout } };
}

describe('resolveSlot in a vertical container', () => {
  const h = makeEditor([para(P1, 'a'), para(P2, 'b'), para(P3, 'c')]);
  const env = envOf(h, { [P1]: box(0, 0, 800, 100), [P2]: box(0, 100, 800, 200), [P3]: box(0, 200, 800, 300) });

  it.each([
    ['above the first child', at(10, -40), 0],
    ['top half of the first child', at(10, 20), 0],
    ['bottom half of the first child', at(10, 80), 1],
    ['top half of the second child', at(10, 120), 1],
    ['bottom half of the second child', at(10, 199), 2],
    ['bottom half of the last child', at(10, 260), 3],
    ['below the last child', at(10, 900), 3],
  ])('%s', (_name, pointer, index) => {
    expect(resolveSlot('root', pointer, insert(para(NEW)), env)).toEqual({ parentId: 'root', index });
  });

  it('ignores the x position', () => {
    expect(resolveSlot('root', at(5000, 80), insert(para(NEW)), env)).toEqual({ parentId: 'root', index: 1 });
  });
});

describe('resolveSlot in a horizontal container', () => {
  const h = makeEditor([rowGroup(G1, [para(P1, 'a'), para(P2, 'b'), para(P3, 'c')])]);
  const ltr = { [P1]: box(0, 0, 100, 50), [P2]: box(110, 0, 210, 50), [P3]: box(220, 0, 320, 50) };

  it.each([
    ['start half of the first child', at(20, 25), 0],
    ['end half of the first child', at(70, 25), 1],
    ['start half of the second child', at(150, 25), 1],
    ['end half of the second child', at(200, 25), 2],
    ['past the last child', at(600, 25), 3],
    ['before the first child', at(-30, 25), 0],
    ['above the line, nearest in two dimensions', at(300, -20), 3],
  ])('%s', (_name, pointer, index) => {
    expect(resolveSlot(G1, pointer, insert(para(NEW)), envOf(h, ltr))).toEqual({ parentId: G1, index });
  });

  it('starts at the right edge in right-to-left content', () => {
    const rtl = { [P1]: box(700, 0, 800, 50), [P2]: box(590, 0, 690, 50), [P3]: box(480, 0, 580, 50) };
    const env = envOf(h, rtl, true);
    expect(resolveSlot(G1, at(780, 25), insert(para(NEW)), env)).toEqual({ parentId: G1, index: 0 });
    expect(resolveSlot(G1, at(720, 25), insert(para(NEW)), env)).toEqual({ parentId: G1, index: 1 });
    expect(resolveSlot(G1, at(500, 25), insert(para(NEW)), env)).toEqual({ parentId: G1, index: 3 });
  });

  it('reads core/columns as horizontal and a stack group as vertical', () => {
    const m = makeEditor([columns(C1, [[], []]), group(G2, [])]);
    const rules = { state: m.s(), registry: m.editor.registry };
    expect(containerAxis(rules, C1)).toBe('horizontal');
    expect(containerAxis(rules, G2)).toBe('vertical');
    expect(containerAxis(rules, 'root')).toBe('vertical');
  });
});

describe('resolveSlot in a grid whose children wrap onto two rows', () => {
  const h = makeEditor([rowGroup(G1, [para(P1, 'a'), para(P2, 'b'), para(P3, 'c'), para(P4, 'd')], 'grid')]);
  const env = envOf(h, {
    [P1]: box(0, 0, 100, 50),
    [P2]: box(110, 0, 210, 50),
    [P3]: box(0, 60, 100, 110),
    [P4]: box(110, 60, 210, 110),
  });

  it.each([
    ['first row, end of the first cell', at(80, 25), 1],
    ['first row, end of the last cell', at(205, 25), 2],
    ['second row, start of its first cell', at(20, 80), 2],
    ['second row, end of its last cell', at(190, 80), 4],
    ['second row, far right', at(900, 80), 4],
    ['in the gap between the rows, nearest cell first', at(30, 53), 0],
  ])('%s', (_name, pointer, index) => {
    expect(resolveSlot(G1, pointer, insert(para(NEW)), env)).toEqual({ parentId: G1, index });
  });
});

describe('locateSlot', () => {
  it('gives an empty container one slot, index 0', () => {
    const h = makeEditor([group(G1, [])]);
    expect(locateSlot(G1, at(5, 5), envOf(h, {}))).toEqual({ parentId: G1, index: 0 });
    expect(resolveSlot(G1, at(5, 5), insert(para(NEW)), envOf(h, {}))).toEqual({ parentId: G1, index: 0 });
  });

  it('goes after the last child when no child has a rect (a collapsed list view row)', () => {
    const h = makeEditor([group(G1, [para(P1), para(P2)])]);
    expect(locateSlot(G1, at(5, 5), envOf(h, {}))).toEqual({ parentId: G1, index: 2 });
  });

  it('passes over children without a rect', () => {
    const h = makeEditor([para(P1), para(P2), para(P3)]);
    const env = envOf(h, { [P1]: box(0, 0, 100, 100), [P3]: box(0, 200, 100, 300) });
    expect(locateSlot('root', at(5, 260), env)).toEqual({ parentId: 'root', index: 3 });
    expect(locateSlot('root', at(5, 210), env)).toEqual({ parentId: 'root', index: 2 });
  });
});

describe('checkSlot', () => {
  it('refuses a slot that would not move anything', () => {
    const h = makeEditor([para(P1), para(P2), para(P3)]);
    const rules = { state: h.s(), registry: h.editor.registry };
    expect(checkSlot({ parentId: 'root', index: 1 }, move(P2), rules)).toBe('no_op');
    expect(checkSlot({ parentId: 'root', index: 2 }, move(P2), rules)).toBe('no_op');
    expect(checkSlot({ parentId: 'root', index: 0 }, move(P2), rules)).toBeNull();
    expect(checkSlot({ parentId: 'root', index: 3 }, move(P2), rules)).toBeNull();
    // Two selected siblings: the slots between and around them change nothing.
    expect(checkSlot({ parentId: 'root', index: 1 }, move(P1, P2), rules)).toBe('no_op');
    expect(checkSlot({ parentId: 'root', index: 3 }, move(P1, P2), rules)).toBeNull();
  });

  it('refuses a slot inside a dragged block', () => {
    const h = makeEditor([group(G1, [group(G2, [para(P1)])]), para(P2)]);
    const rules = { state: h.s(), registry: h.editor.registry };
    expect(checkSlot({ parentId: G2, index: 0 }, move(G1), rules)).toBe('inside_itself');
    expect(checkSlot({ parentId: G1, index: 0 }, move(G1), rules)).toBe('inside_itself');
  });

  it('applies canInsert: allowedChildren, deniedChildren and allowedParents', () => {
    const h = makeEditor([columns(C1, [[para(P1)], []]), group(G1, [])]);
    const rules = { state: h.s(), registry: h.editor.registry };
    const [col0] = h.s().children[C1] ?? [];
    // A paragraph cannot go straight into columns, only into a column.
    expect(checkSlot({ parentId: C1, index: 0 }, insert(para(NEW)), rules)).toBe('not_allowed');
    expect(checkSlot({ parentId: col0 as string, index: 0 }, insert(para(NEW)), rules)).toBeNull();
    // A section may not go into a column (deniedChildren).
    const section: Block = { id: NEW, type: 'core/section', attrs: { tag: 'section' }, inner: [] };
    expect(checkSlot({ parentId: col0 as string, index: 0 }, insert(section), rules)).toBe('not_allowed');
    // A button only goes into buttons (allowedParents).
    const button: Block = { id: NEW, type: 'core/button', attrs: { label: [], href: '' } };
    expect(checkSlot({ parentId: 'root', index: 0 }, insert(button), rules)).toBe('not_allowed');
    // A leaf is not a container.
    expect(checkSlot({ parentId: P1, index: 0 }, insert(para(bid('other'))), rules)).toBe('not_allowed');
  });

  it('checks the depth of the slot plus the height of the dragged subtree', () => {
    // Groups nested seven deep: the innermost is at depth 7, so its children are at depth 8, the limit.
    let inner: Block[] = [];
    const ids: string[] = [];
    for (let i = 7; i >= 1; i--) {
      const id = bid(`deep${i}`);
      ids.unshift(id);
      inner = [group(id, inner)];
    }
    const h = makeEditor(inner);
    const rules = { state: h.s(), registry: h.editor.registry };
    const deepest = ids[ids.length - 1] as string;
    expect(checkSlot({ parentId: deepest, index: 0 }, insert(para(NEW)), rules)).toBeNull();
    // An empty group has height 0 and fits; a group holding a paragraph has height 1 and does not.
    expect(checkSlot({ parentId: deepest, index: 0 }, insert(group(NEW, [])), rules)).toBeNull();
    const tall = group(NEW, [para(bid('leaf'))]);
    expect(heightOf(tall)).toBe(1);
    expect(checkSlot({ parentId: deepest, index: 0 }, insert(tall), rules)).toBe('too_deep');
    // One level up it fits.
    expect(checkSlot({ parentId: ids[ids.length - 2] as string, index: 0 }, insert(tall), rules)).toBeNull();
  });

  it('counts the height of a moved subtree too', () => {
    let inner: Block[] = [];
    const ids: string[] = [];
    for (let i = 6; i >= 1; i--) {
      const id = bid(`deep${i}`);
      ids.unshift(id);
      inner = [group(id, inner)];
    }
    // G1 holds G2 holds a paragraph: height 2. The innermost of the six is at depth 6, its children at 7.
    const h = makeEditor([...inner, group(G1, [group(G2, [para(P1)])])]);
    const rules = { state: h.s(), registry: h.editor.registry };
    expect(checkSlot({ parentId: ids[5] as string, index: 0 }, move(G1), rules)).toBe('too_deep');
    expect(checkSlot({ parentId: ids[4] as string, index: 0 }, move(G1), rules)).toBeNull();
  });

  it('applies maxChildren, except for a move inside the same parent', () => {
    const full = columns(C1, [[], [], [], []]);
    const h = makeEditor([full, columns(C2, [[], [], []])]);
    const rules = { state: h.s(), registry: h.editor.registry };
    const fromC2 = (h.s().children[C2] ?? [])[0] as string;
    const inC1 = h.s().children[C1] ?? [];
    expect(checkSlot({ parentId: C1, index: 0 }, move(fromC2), rules)).toBe('max_children');
    // Reordering the columns of the full block is fine.
    expect(checkSlot({ parentId: C1, index: 0 }, move(inC1[3] as string), rules)).toBeNull();
  });

  it('applies minChildren of the container the blocks leave', () => {
    const h = makeEditor([columns(C1, [[], []]), columns(C2, [[], []])]);
    const rules = { state: h.s(), registry: h.editor.registry };
    const fromC1 = (h.s().children[C1] ?? [])[0] as string;
    expect(checkSlot({ parentId: C2, index: 0 }, move(fromC1), rules)).toBe('min_children');
  });

  it('refuses new blocks past the document limit', () => {
    const blocks = Array.from({ length: 2000 }, (_, i) => para(bid(`n${i}`)));
    const h = makeEditor(blocks);
    const rules = { state: h.s(), registry: h.editor.registry };
    expect(checkSlot({ parentId: 'root', index: 0 }, insert(para(NEW)), rules)).toBe('too_many_blocks');
    expect(checkSlot({ parentId: 'root', index: 0 }, move(bid('n5')), rules)).toBeNull();
  });

  it('moves a block of an unknown type where any block may go, and never inserts one', () => {
    const unknown: Block = { id: P4, type: 'acme/widget', attrs: {} };
    const h = makeEditor([unknown, group(G1, []), columns(C1, [[], []])]);
    const rules = { state: h.s(), registry: h.editor.registry };
    expect(checkSlot({ parentId: G1, index: 0 }, move(P4), rules)).toBeNull();
    expect(checkSlot({ parentId: C1, index: 0 }, move(P4), rules)).toBe('not_allowed');
    expect(checkSlot({ parentId: 'root', index: 0 }, insert({ ...unknown, id: NEW }), rules)).toBe('not_allowed');
  });
});

describe('pickSlot', () => {
  it('takes the innermost container under the pointer', () => {
    const h = makeEditor([para(P1), group(G1, [para(P2), para(P3)])]);
    const env = envOf(h, {
      [P1]: box(0, 0, 800, 100),
      [G1]: box(0, 100, 800, 400),
      [P2]: box(20, 120, 780, 250),
      [P3]: box(20, 250, 780, 380),
    });
    const pick = pickSlot(['root', G1], at(100, 300), insert(para(NEW)), env);
    expect(pick.slot).toEqual({ parentId: G1, index: 1 });
    expect(pick.hovered).toBe(G1);
  });

  it('gives the edge zone of a container to its parent', () => {
    const h = makeEditor([para(P1), group(G1, [para(P2)]), para(P3)]);
    const env = envOf(h, {
      [P1]: box(0, 0, 800, 100),
      [G1]: box(0, 100, 800, 400),
      [P2]: box(20, 120, 780, 380),
      [P3]: box(0, 400, 800, 500),
    });
    // Just inside the group's bottom edge: after the group, in the page.
    expect(pickSlot(['root', G1], at(400, 400 - EDGE_ZONE + 2), insert(para(NEW)), env).slot).toEqual({ parentId: 'root', index: 2 });
    // Just inside its top edge: before the group.
    expect(pickSlot(['root', G1], at(400, 100 + 3), insert(para(NEW)), env).slot).toEqual({ parentId: 'root', index: 1 });
    // Farther in: inside the group.
    expect(pickSlot(['root', G1], at(400, 100 + EDGE_ZONE + 10), insert(para(NEW)), env).slot).toEqual({ parentId: G1, index: 0 });
  });

  it('in the list view, leaves a container by its top edge or its start strip, not by the bottom edge nested rows share', () => {
    const h = makeEditor([para(P1), group(G1, [para(P2), group(G2, [para(P3)])]), para(P4)]);
    // Row items 32 px high, each level indented 20 px; a container's item holds its children's items.
    const rects: Record<string, Rect> = {
      [P1]: box(0, 0, 300, 32),
      [G1]: box(0, 32, 300, 160),
      [P2]: box(20, 64, 300, 96),
      [G2]: box(20, 96, 300, 160),
      [P3]: box(40, 128, 300, 160),
      [P4]: box(0, 160, 300, 192),
    };
    const env: SlotEnv = { ...envOf(h, rects), orientation: () => 'vertical', inEdge: (id, p) => inListEdgeZone(p, rects[id]) };
    const pick = (x: number, y: number) => pickSlot(['root', G1, G2], at(x, y), insert(para(NEW)), env).slot;
    // The bottom of the innermost row: after P3, still inside G2.
    expect(pick(200, 158)).toEqual({ parentId: G2, index: 1 });
    // The same height at G2's start strip: after G2, in G1.
    expect(pick(25, 158)).toEqual({ parentId: G1, index: 2 });
    // The top edge of G2's row: before G2.
    expect(pick(200, 100)).toEqual({ parentId: G1, index: 1 });
    // G2's row below its top edge: into G2, first.
    expect(pick(200, 115)).toEqual({ parentId: G2, index: 0 });
    expect(inListEdgeZone(at(295, 115), rects[G2], true)).toBe(true);
    expect(inListEdgeZone(at(25, 115), rects[G2], true)).toBe(false);
  });

  it('falls back from a refusing container to the next one outward', () => {
    const h = makeEditor([para(P1), columns(C1, [[para(P2)], []]), para(P3)]);
    const [col0] = h.s().children[C1] ?? [];
    const env = envOf(h, {
      [P1]: box(0, 0, 800, 100),
      [C1]: box(0, 100, 800, 500),
      [col0 as string]: box(0, 100, 400, 500),
      [P2]: box(20, 120, 380, 480),
      [P3]: box(0, 500, 800, 600),
    });
    const section: Block = { id: NEW, type: 'core/section', attrs: { tag: 'section' }, inner: [] };
    // Over the lower half of the column: the column and the columns block refuse a section, the page takes it
    // after the columns block.
    const pick = pickSlot(['root', C1, col0 as string], at(200, 400), insert(section), env);
    expect(pick.slot).toEqual({ parentId: 'root', index: 2 });
    expect(pick.containerId).toBe('root');
    // A paragraph goes into the column itself.
    expect(pickSlot(['root', C1, col0 as string], at(200, 400), insert(para(NEW)), env).slot).toEqual({ parentId: col0, index: 1 });
  });

  it('reports the refusal when no container takes the blocks', () => {
    const h = makeEditor([columns(C1, [[], []]), columns(C2, [[], []])]);
    const fromC1 = (h.s().children[C1] ?? [])[0] as string;
    const [c2a] = h.s().children[C2] ?? [];
    const env = envOf(h, { [C1]: box(0, 0, 800, 100), [C2]: box(0, 100, 800, 200), [c2a as string]: box(0, 100, 400, 200) });
    const pick = pickSlot(['root', C2, c2a as string], at(100, 150), move(fromC1), env);
    expect(pick.slot).toBeNull();
    expect(pick.refusal).not.toBeNull();
  });

  it('stops at a slot that changes nothing instead of throwing the block into the parent', () => {
    const h = makeEditor([group(G1, [para(P1), para(P2)])]);
    const env = envOf(h, { [G1]: box(0, 0, 800, 300), [P1]: box(20, 20, 780, 150), [P2]: box(20, 150, 780, 280) });
    const pick = pickSlot(['root', G1], at(100, 60), move(P1), env);
    expect(pick.slot).toBeNull();
    expect(pick.refusal).toBeNull();
  });
});

describe('listSlots', () => {
  it('lists the valid slots in document order, entering and leaving containers, with the origin', () => {
    const h = makeEditor([para(P1), group(G1, [para(P2)]), para(P3)]);
    const rules = { state: h.s(), registry: h.editor.registry };
    const { slots, origin } = listSlots(rules, move(P3));
    expect(slots).toEqual([
      { parentId: 'root', index: 0 },
      { parentId: 'root', index: 1 },
      { parentId: G1, index: 0 },
      { parentId: G1, index: 1 },
      { parentId: 'root', index: 2 },
    ]);
    expect(slots[origin]).toEqual({ parentId: 'root', index: 2 });
  });

  it('leaves out the dragged container and the slots inside it', () => {
    const h = makeEditor([para(P1), group(G1, [para(P2)])]);
    const { slots } = listSlots({ state: h.s(), registry: h.editor.registry }, move(G1));
    expect(slots.every((s) => s.parentId === 'root')).toBe(true);
  });

  it('positionAfterDrop says where the first block ends up and how many the parent holds', () => {
    const h = makeEditor([para(P1), para(P2), para(P3), group(G1, [para(P4)])]);
    const rules = { state: h.s(), registry: h.editor.registry };
    expect(positionAfterDrop(rules, { parentId: 'root', index: 3 }, move(P1))).toEqual({ position: 3, count: 4 });
    expect(positionAfterDrop(rules, { parentId: G1, index: 1 }, move(P1))).toEqual({ position: 2, count: 2 });
    expect(positionAfterDrop(rules, { parentId: 'root', index: 0 }, insert(para(NEW)))).toEqual({ position: 1, count: 5 });
  });
});
