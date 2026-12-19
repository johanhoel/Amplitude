// diffDocs and wordDiff (PLAN 7.3, 12.11, 16.2 `diffDocs`, D66): a move inside a column, a move between
// containers, a text edit with its word diff, an attribute change, add and remove, and nested containers, with
// the core block definitions.
import { describe, expect, it } from 'vitest';
import { registerCoreBlocks } from '@folio/shared/blocks';
import { BlockRegistry } from '@folio/shared/registry';
import { diffDocs, wordDiff, type Block, type BlockDiff, type FolioDoc, type WordOp } from '@folio/shared/schema';

const registry = new BlockRegistry();
registerCoreBlocks(registry);

const TITLES: Record<string, string> = {
  'blocks.columns.title': 'Columns',
  'blocks.column.title': 'Column',
  'blocks.group.title': 'Group',
  'blocks.paragraph.title': 'Paragraph',
};
const t = (key: string) => TITLES[key] ?? key;

const bid = (name: string) => `b_${name.padEnd(10, '0')}`;
const doc = (...blocks: Block[]): FolioDoc => ({ v: 1, blocks });
const para = (name: string, text: string, marks: { type: string }[] = []): Block => ({
  id: bid(name),
  type: 'core/paragraph',
  attrs: { text: text === '' ? [] : [{ type: 'text', text, ...(marks.length > 0 ? { marks } : {}) }], dropCap: false },
});
const heading = (name: string, text: string, level = 2): Block => ({ id: bid(name), type: 'core/heading', attrs: { text: [{ type: 'text', text }], level } });
const image = (name: string, alt = ''): Block => ({ id: bid(name), type: 'core/image', attrs: { mediaId: 3, alt, caption: [] } });
const group = (name: string, inner: Block[]): Block => ({ id: bid(name), type: 'core/group', attrs: { layout: 'stack' }, inner });
const columns = (name: string, cols: Block[][]): Block => ({
  id: bid(name),
  type: 'core/columns',
  attrs: { ratios: cols.map(() => 1) },
  inner: cols.map((inner, i) => ({ id: bid(`${name}c${i + 1}`), type: 'core/column', attrs: {}, inner })),
});

const statuses = (diff: BlockDiff[]) => diff.map((d) => [d.id, d.status]);
const entry = (diff: BlockDiff[], name: string) => diff.find((d) => d.id === bid(name));
const spell = (ops: readonly WordOp[], side: 'from' | 'to') =>
  ops
    .filter((o) => o.op === 'eq' || o.op === (side === 'from' ? 'del' : 'ins'))
    .map((o) => o.text)
    .join('');
const joined = (ops: readonly WordOp[], op: WordOp['op']) =>
  ops
    .filter((o) => o.op === op)
    .map((o) => o.text)
    .join('');

describe('wordDiff', () => {
  it('marks the words that changed, and its runs spell both texts', () => {
    const ops = wordDiff('The quick brown fox', 'The slow brown fox jumps');
    expect(joined(ops, 'del')).toBe('quick');
    expect(joined(ops, 'ins')).toBe('slow jumps');
    expect(joined(ops, 'eq')).toContain(' brown fox');
    expect(spell(ops, 'from')).toBe('The quick brown fox');
    expect(spell(ops, 'to')).toBe('The slow brown fox jumps');
  });

  it('merges neighboring runs of one kind', () => {
    const ops = wordDiff('a b c', 'x y z');
    expect(ops.every((o, i) => i === 0 || o.op !== ops[i - 1]?.op)).toBe(true);
  });

  it('is one equal run for the same text, and nothing for two empty ones', () => {
    expect(wordDiff('Same text', 'Same text')).toEqual([{ op: 'eq', text: 'Same text' }]);
    expect(wordDiff('', '')).toEqual([]);
  });

  it('handles empty sides', () => {
    expect(wordDiff('', 'New')).toEqual([{ op: 'ins', text: 'New' }]);
    expect(wordDiff('Old', '')).toEqual([{ op: 'del', text: 'Old' }]);
  });

  it('gives up on aligning two long unrelated texts: the old text is deleted and the new one inserted', () => {
    const a = Array.from({ length: 3000 }, (_, i) => `a${i}`).join(' ');
    const b = Array.from({ length: 3000 }, (_, i) => `b${i}`).join(' ');
    expect(wordDiff(a, b)).toEqual([
      { op: 'del', text: a },
      { op: 'ins', text: b },
    ]);
  });
});

describe('diffDocs', () => {
  it('lists added, removed, changed and unchanged blocks in the order of the new document, removed ones in place', () => {
    const from = doc(heading('h1', 'Welcome'), para('p1', 'First paragraph'), para('p2', 'Going away'), para('p4', 'Last'));
    const to = doc(heading('h1', 'Welcome'), para('p1', 'First new paragraph'), para('p3', 'Fresh'), para('p4', 'Last'));
    expect(statuses(diffDocs(from, to, registry, t))).toEqual([
      [bid('h1'), 'same'],
      [bid('p1'), 'changed'],
      [bid('p2'), 'removed'],
      [bid('p3'), 'added'],
      [bid('p4'), 'same'],
    ]);
  });

  it('gives a text edit its word diff', () => {
    const [d] = diffDocs(doc(para('p1', 'Open from nine to five.')), doc(para('p1', 'Open from eight to five, daily.')), registry, t);
    expect(d?.status).toBe('changed');
    expect(joined(d?.words ?? [], 'del')).toBe('nine');
    expect(joined(d?.words ?? [], 'ins')).toBe('eight, daily');
    expect(spell(d?.words ?? [], 'from')).toBe('Open from nine to five.');
    expect(spell(d?.words ?? [], 'to')).toBe('Open from eight to five, daily.');
    expect(d?.attrs).toBeUndefined();
  });

  it('lists an attribute change by name, and a mark change on the same words as an attribute', () => {
    const level = diffDocs(doc(heading('h1', 'Title', 2)), doc(heading('h1', 'Title', 3)), registry, t)[0];
    expect(level).toMatchObject({ status: 'changed', attrs: [{ name: 'level', from: 2, to: 3 }] });
    expect(level?.words).toBeUndefined();

    const bold = diffDocs(doc(para('p1', 'Same words')), doc(para('p1', 'Same words', [{ type: 'bold' }])), registry, t)[0];
    expect(bold?.status).toBe('changed');
    expect(bold?.attrs?.map((a) => a.name)).toEqual(['text']);
  });

  it('word-diffs a plain text attribute such as alt', () => {
    const [d] = diffDocs(doc(image('i1', 'A boat')), doc(image('i1', 'A red boat')), registry, t);
    expect(joined(d?.words ?? [], 'ins').trim()).toBe('red');
  });

  it('names a type change first among the attributes', () => {
    const from = doc(para('x1', 'Hello'));
    const to = doc(heading('x1', 'Hello'));
    expect(diffDocs(from, to, registry, t)[0]?.attrs?.[0]).toEqual({ name: 'type', from: 'core/paragraph', to: 'core/heading' });
  });

  it('finds the one block that moved among its siblings', () => {
    const from = doc(para('p1', 'a'), para('p2', 'b'), para('p3', 'c'));
    const to = doc(para('p2', 'b'), para('p3', 'c'), para('p1', 'a'));
    const diff = diffDocs(from, to, registry, t);
    expect(diff.filter((d) => d.status === 'moved').map((d) => d.id)).toEqual([bid('p1')]);
    expect(entry(diff, 'p1')).toMatchObject({ fromPath: '1', toPath: '3' });
  });

  it('gives a move inside a column the column path on both sides', () => {
    const from = doc(columns('cols', [[para('p1', 'a'), para('p2', 'b'), para('p3', 'c')], []]));
    const to = doc(columns('cols', [[para('p2', 'b'), para('p3', 'c'), para('p1', 'a')], []]));
    const diff = diffDocs(from, to, registry, t);
    expect(entry(diff, 'p1')).toMatchObject({ status: 'moved', fromPath: 'Columns > Column 1 > 1', toPath: 'Columns > Column 1 > 3' });
    expect(entry(diff, 'p2')?.status).toBe('same');
    expect(entry(diff, 'p3')?.status).toBe('same');
  });

  it('gives a move between containers the path it moved along', () => {
    const from = doc(image('i1'), columns('cols', [[para('p1', 'Left')], []]));
    const to = doc(columns('cols', [[para('p1', 'Left')], [image('i1')]]));
    const diff = diffDocs(from, to, registry, t);
    expect(entry(diff, 'i1')).toMatchObject({ status: 'moved', fromPath: '1', toPath: 'Columns > Column 2 > 1' });
    expect(entry(diff, 'p1')?.status).toBe('same');
    // The columns block went from second to first place only because the image left: not a move.
    expect(entry(diff, 'cols')?.status).toBe('same');
  });

  it('keeps a moved block that also changed as changed, with both paths', () => {
    const from = doc(columns('cols', [[para('p1', 'Left')], []]));
    const to = doc(columns('cols', [[], [para('p1', 'Right')]]));
    expect(entry(diff(from, to), 'p1')).toMatchObject({ status: 'changed', fromPath: 'Columns > Column 1 > 1', toPath: 'Columns > Column 2 > 1' });
  });

  it('follows nested containers: a group in a column, added and removed with what it holds', () => {
    const from = doc(columns('cols', [[para('p1', 'a')], [group('g1', [para('gp', 'In the group')])]]), para('p9', 'end'));
    const to = doc(columns('cols', [[para('p1', 'a')], [group('g1', [para('gp', 'In the group'), para('gq', 'Added inside')])]]), para('p9', 'end'));
    const added = diffDocs(from, to, registry, t);
    expect(entry(added, 'gq')?.status).toBe('added');
    expect(statuses(added).filter(([, s]) => s !== 'same')).toEqual([[bid('gq'), 'added']]);

    const moved = diffDocs(from, doc(columns('cols', [[para('p1', 'a')], [group('g1', [])]]), para('gp', 'In the group'), para('p9', 'end')), registry, t);
    expect(entry(moved, 'gp')).toMatchObject({ status: 'moved', fromPath: 'Columns > Column 2 > Group 1 > 1', toPath: '2' });

    const removed = diffDocs(from, doc(columns('cols', [[para('p1', 'a')], []]), para('p9', 'end')), registry, t);
    expect(statuses(removed)).toEqual([
      [bid('cols'), 'same'],
      [bid('colsc1'), 'same'],
      [bid('p1'), 'same'],
      [bid('colsc2'), 'same'],
      [bid('g1'), 'removed'],
      [bid('gp'), 'removed'],
      [bid('p9'), 'same'],
    ]);
  });

  it('shows every block of a first revision as added', () => {
    expect(statuses(diffDocs(doc(), doc(para('p1', 'a'), group('g1', [para('p2', 'b')])), registry, t))).toEqual([
      [bid('p1'), 'added'],
      [bid('g1'), 'added'],
      [bid('p2'), 'added'],
    ]);
  });

  it('falls back to the type for a block without a definition', () => {
    const plugin = (inner: Block[]): Block => ({ id: bid('acme'), type: 'acme/box', attrs: {}, inner });
    const diff = diffDocs(doc(plugin([para('p1', 'a')]), para('p2', 'b')), doc(plugin([]), para('p2', 'b'), para('p1', 'a')), registry, t);
    expect(entry(diff, 'p1')).toMatchObject({ status: 'moved', fromPath: 'acme/box > 1', toPath: '3' });
  });
});

function diff(from: FolioDoc, to: FolioDoc): BlockDiff[] {
  return diffDocs(from, to, registry, t);
}
