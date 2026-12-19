// The list view's tree logic and labels (PLAN 12.8): rows on show, the Tab stop, multi-select on one parent, the
// anchor a rename sets, and the label of a row.
import { describe, expect, it } from 'vitest';
import { blockLabel, blockText, LABEL_LENGTH } from '../../../src/editor/list-view/labels';
import { normalizeAnchor, rangeSelection, tabStop, toggledSelection, visibleRows } from '../../../src/editor/list-view/tree';
import { editorI18n } from '../dnd/catalogs';
import { bid, group, heading, image, makeEditor, para } from '../store/fixtures';

const P1 = bid('p1');
const P2 = bid('p2');
const P3 = bid('p3');
const P4 = bid('p4');
const G1 = bid('g1');
const G2 = bid('g2');

describe('visibleRows', () => {
  it('lists every block in document order with its level, and hides the children of a collapsed container', () => {
    const h = makeEditor([para(P1), group(G1, [para(P2), group(G2, [para(P3)])]), para(P4)]);
    expect(visibleRows(h.s(), {})).toEqual([
      { id: P1, parentId: 'root', level: 1 },
      { id: G1, parentId: 'root', level: 1 },
      { id: P2, parentId: G1, level: 2 },
      { id: G2, parentId: G1, level: 2 },
      { id: P3, parentId: G2, level: 3 },
      { id: P4, parentId: 'root', level: 1 },
    ]);
    expect(visibleRows(h.s(), { [G1]: true }).map((r) => r.id)).toEqual([P1, G1, P4]);
    expect(visibleRows(h.s(), { [G2]: true }).map((r) => r.id)).toEqual([P1, G1, P2, G2, P4]);
  });
});

describe('tabStop', () => {
  const rows = [P1, P2, P3];
  it('is the focused row while focus is in the tree', () => {
    expect(tabStop(rows, P3, P1, true)).toBe(P3);
  });
  it('is the selected block otherwise', () => {
    expect(tabStop(rows, P3, P1, false)).toBe(P1);
  });
  it('falls back to the row focused last, then the first row', () => {
    expect(tabStop(rows, P2, null, false)).toBe(P2);
    expect(tabStop(rows, bid('gone'), bid('hidden'), false)).toBe(P1);
    expect(tabStop([], null, null, false)).toBeNull();
  });
});

describe('multi-select in the list view', () => {
  const h = makeEditor([para(P1), para(P2), para(P3), group(G1, [para(P4)])]);

  it('Shift selects the range from the anchor among siblings', () => {
    expect(rangeSelection(h.s(), { kind: 'blocks', ids: [P1], anchor: P1 }, P3)).toEqual({ ids: [P1, P2, P3], anchor: P1 });
    expect(rangeSelection(h.s(), { kind: 'blocks', ids: [P3], anchor: P3 }, P1)).toEqual({ ids: [P1, P2, P3], anchor: P3 });
  });

  it('starts over in another parent', () => {
    expect(rangeSelection(h.s(), { kind: 'blocks', ids: [P1], anchor: P1 }, P4)).toEqual({ ids: [P4], anchor: P4 });
    expect(rangeSelection(h.s(), { kind: 'none' }, P2)).toEqual({ ids: [P2], anchor: P2 });
  });

  it('Ctrl adds and removes one sibling, in document order', () => {
    expect(toggledSelection(h.s(), { kind: 'blocks', ids: [P3], anchor: P3 }, P1)).toEqual({ ids: [P1, P3], anchor: P3 });
    expect(toggledSelection(h.s(), { kind: 'blocks', ids: [P1, P3], anchor: P3 }, P3)).toEqual({ ids: [P1], anchor: P1 });
    expect(toggledSelection(h.s(), { kind: 'blocks', ids: [P1], anchor: P1 }, P1)).toBeNull();
    expect(toggledSelection(h.s(), { kind: 'blocks', ids: [P1], anchor: P1 }, P4)).toEqual({ ids: [P4], anchor: P4 });
  });
});

describe('normalizeAnchor', () => {
  it.each([
    ['intro', 'intro'],
    ['  Intro Part  ', 'intro-part'],
    ['Step 2', 'step-2'],
    ['', ''],
    ['   ', ''],
    ['2nd', null],
    ['a_b', null],
    ['über', null],
    ['x'.repeat(65), null],
  ])('%j gives %j', (input, expected) => {
    expect(normalizeAnchor(input)).toBe(expected);
  });
});

describe('row labels', () => {
  const t = editorI18n().t;

  it('uses the anchor, then the text, then the block title', () => {
    const h = makeEditor([
      { ...heading(P1, 'Chapter one'), attrs: { text: [{ type: 'text', text: 'Chapter one' }], level: 2, anchor: 'chapter-1' } },
      para(P2, 'Some   words\nhere'),
      para(P3),
      image(P4),
    ]);
    const rules = { state: h.s(), registry: h.editor.registry };
    expect(blockLabel(rules, t, P1)).toBe('chapter-1');
    expect(blockLabel(rules, t, P2)).toBe('Some words here');
    expect(blockLabel(rules, t, P3)).toBe('Paragraph');
    expect(blockLabel(rules, t, P4)).toBe('Image');
  });

  it('cuts the text at 40 characters', () => {
    const long = 'A sentence that runs on well past the forty characters a row shows.';
    const h = makeEditor([para(P1, long)]);
    const label = blockText({ state: h.s(), registry: h.editor.registry }, P1);
    expect(label).toBe(`${long.slice(0, LABEL_LENGTH).trimEnd()}\u2026`);
    expect(label.length).toBeLessThanOrEqual(LABEL_LENGTH + 1);
  });
});
