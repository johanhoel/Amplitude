// Every store action and its undo (PLAN 12.14).
import type { ListJSON, Paragraphs } from '@folio/shared/richtext';
import { LIMITS, type Block } from '@folio/shared/schema';
import { describe, expect, it } from 'vitest';
import { createBlock } from '../../../src/editor/store';
import { bid, columns, group, heading, image, list, makeEditor, para, plain, text } from './fixtures';

const P1 = bid('p1');
const P2 = bid('p2');
const P3 = bid('p3');
const H1 = bid('h1');
const G1 = bid('g1');
const C1 = bid('cols1');

/** The document as type:text lines, nested with indentation, for compact comparisons. */
function outline(m: ReturnType<typeof makeEditor>): string[] {
  const out: string[] = [];
  const visit = (blocks: Block[], depth: number) => {
    for (const b of blocks) {
      const t = b.attrs['text'] !== undefined ? `:${plain(b.attrs['text'])}` : '';
      out.push(`${'  '.repeat(depth)}${b.type.replace('core/', '')}${t}`);
      visit(b.inner ?? [], depth + 1);
    }
  };
  visit(m.editor.toDoc().blocks, 0);
  return out;
}

/** Runs `change`, checks it made one undo step, and checks undo and redo bring both documents back. */
function roundTrip(m: ReturnType<typeof makeEditor>, change: () => void) {
  const snap = () => JSON.stringify({ doc: m.editor.toDoc(), fields: m.s().fields });
  const before = snap();
  const steps = m.editor.history.counts.getState().undo;
  change();
  const after = snap();
  expect(after).not.toBe(before);
  expect(m.editor.history.counts.getState().undo).toBe(steps + 1);
  expect(m.editor.undo()).toBe(true);
  expect(snap()).toBe(before);
  expect(m.editor.redo()).toBe(true);
  expect(snap()).toBe(after);
}

describe('insertBlocks', () => {
  it('inserts at the slot and undoes', () => {
    const m = makeEditor([para(P1, 'one'), para(P2, 'two')]);
    roundTrip(m, () => {
      const r = m.a.insertBlocks([para(P3, 'new')], { parentId: 'root', index: 1 });
      expect(r).toEqual({ ok: true, ids: [P3] });
    });
    expect(outline(m)).toEqual(['paragraph:one', 'paragraph:new', 'paragraph:two']);
    expect(m.s().dirty).toBe(true);
  });

  it('inserts into a container and gives repeated ids new ones', () => {
    const m = makeEditor([group(G1, [para(P1, 'inside')])]);
    const r = m.a.insertBlocks([para(P1, 'copy')], { parentId: G1, index: 1 });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.ids[0]).not.toBe(P1);
    expect(outline(m)).toEqual(['group', '  paragraph:inside', '  paragraph:copy']);
  });

  it('refuses a column at the top level, with a notice', () => {
    const m = makeEditor([para(P1)]);
    const col = createBlock(m.editor.registry, 'core/column');
    expect(m.a.insertBlocks([col], { parentId: 'root', index: 0 })).toEqual({ ok: false, reason: 'not_allowed' });
    expect(m.ui().notices).toHaveLength(1);
    expect(m.ui().notices[0]).toMatchObject({ key: 'editor.notice.not_allowed', keyVars: { block: 'blocks.column.title' } });
    expect(m.editor.history.canUndo()).toBe(false);
  });

  it('refuses a section inside a section and a block into a leaf', () => {
    const S = bid('sec1');
    const m = makeEditor([{ id: S, type: 'core/section', attrs: {}, inner: [] }]);
    const inner = createBlock(m.editor.registry, 'core/section');
    expect(m.a.insertBlocks([inner], { parentId: S, index: 0 })).toMatchObject({ ok: false, reason: 'not_allowed' });
    const m2 = makeEditor([para(P1)]);
    expect(m2.a.insertBlocks([para(P2)], { parentId: P1, index: 0 })).toMatchObject({ ok: false, reason: 'not_allowed' });
  });

  it('refuses a tree deeper than LIMITS.depth, counting the height of the inserted subtree', () => {
    let tree: Block = para(bid('leaf'));
    for (let i = 0; i < LIMITS.depth - 1; i++) tree = group(bid(`gg${i}`), [tree]);
    const ok = makeEditor([]);
    expect(ok.a.insertBlocks([tree], { parentId: 'root', index: 0 }).ok).toBe(true);
    const m = makeEditor([group(G1, [])]);
    expect(m.a.insertBlocks([tree], { parentId: G1, index: 0 })).toMatchObject({ ok: false, reason: 'too_deep' });
  });

  it('refuses past maxChildren and past LIMITS.blocks', () => {
    const m = makeEditor([columns(C1, [[], [], [], []])]);
    const col = createBlock(m.editor.registry, 'core/column');
    expect(m.a.insertBlocks([col], { parentId: C1, index: 4 })).toMatchObject({ ok: false, reason: 'max_children' });
    const many = Array.from({ length: LIMITS.blocks }, (_, i) => para(bid(`m${i}`)));
    const big = makeEditor(many);
    expect(big.a.insertBlocks([para(bid('one'))], { parentId: 'root', index: 0 })).toMatchObject({
      ok: false,
      reason: 'too_many_blocks',
    });
  });

  it('refuses a block type that is not registered', () => {
    const m = makeEditor([]);
    const r = m.a.insertBlocks([{ id: P1, type: 'forms/form', attrs: {} }], { parentId: 'root', index: 0 });
    expect(r).toMatchObject({ ok: false, reason: 'not_allowed' });
  });
});

describe('removeBlocks', () => {
  it('removes a block with its children and undoes', () => {
    const m = makeEditor([para(P1, 'a'), group(G1, [para(P2, 'b')]), para(P3, 'c')]);
    roundTrip(m, () => expect(m.a.removeBlocks([G1, P2]).ok).toBe(true));
    m.editor.undo();
    expect(outline(m)).toEqual(['paragraph:a', 'group', '  paragraph:b', 'paragraph:c']);
    expect(m.s().byId[P2]).toBeDefined();
  });

  it('refuses to leave columns with fewer than two columns', () => {
    const m = makeEditor([columns(C1, [[], []])]);
    const col = m.s().children[C1]?.[0] as string;
    expect(m.a.removeBlocks([col])).toMatchObject({ ok: false, reason: 'min_children' });
  });

  it('undo selects the restored blocks', () => {
    const m = makeEditor([para(P1, 'a'), para(P2, 'b')]);
    m.a.removeBlocks([P2]);
    m.editor.undo();
    expect(m.ui().selection).toEqual({ kind: 'blocks', ids: [P2], anchor: P2 });
  });
});

describe('moveBlocks', () => {
  it('moves down within a parent, counting the slot before removal', () => {
    const m = makeEditor([para(P1, 'a'), para(P2, 'b'), para(P3, 'c')]);
    roundTrip(m, () => expect(m.a.moveBlocks([P1], { parentId: 'root', index: 3 })).toEqual({ ok: true, ids: [P1] }));
    expect(outline(m)).toEqual(['paragraph:b', 'paragraph:c', 'paragraph:a']);
  });

  it('moves several siblings into a column and out again', () => {
    const m = makeEditor([para(P1, 'a'), para(P2, 'b'), columns(C1, [[], []])]);
    const col2 = m.s().children[C1]?.[1] as string;
    roundTrip(m, () => expect(m.a.moveBlocks([P2, P1], { parentId: col2, index: 0 }).ok).toBe(true));
    expect(m.s().children[col2]).toEqual([P1, P2]);
    expect(m.s().parentOf[P1]).toBe(col2);
  });

  it('refuses a move into the block itself', () => {
    const m = makeEditor([group(G1, [group(bid('g2'), [])])]);
    expect(m.a.moveBlocks([G1], { parentId: bid('g2'), index: 0 })).toMatchObject({ ok: false, reason: 'inside_itself' });
  });

  it('refuses a move that leaves columns under minChildren', () => {
    const C2 = bid('cols2');
    const m = makeEditor([columns(C1, [[], []]), columns(C2, [[], []])]);
    const col = m.s().children[C1]?.[0] as string;
    expect(m.a.moveBlocks([col], { parentId: C2, index: 0 })).toMatchObject({ ok: false, reason: 'min_children' });
  });

  it('lets an unknown block move where any block may go', () => {
    const X = bid('unknown1');
    const m = makeEditor([{ id: X, type: 'forms/form', attrs: { a: 1 } }, group(G1, [])]);
    expect(m.a.moveBlocks([X], { parentId: G1, index: 0 }).ok).toBe(true);
    expect(m.s().byId[X]?.attrs).toEqual({ a: 1 });
  });
});

describe('duplicateBlocks', () => {
  it('copies with new ids after the last block and undoes', () => {
    const m = makeEditor([group(G1, [para(P1, 'x')]), para(P2, 'y')]);
    let ids: string[] = [];
    roundTrip(m, () => {
      const r = m.a.duplicateBlocks([G1]);
      expect(r.ok).toBe(true);
      if (r.ok) ids = r.ids;
    });
    expect(outline(m)).toEqual(['group', '  paragraph:x', 'group', '  paragraph:x', 'paragraph:y']);
    expect(ids[0]).not.toBe(G1);
    const copyChild = m.s().children[ids[0] as string]?.[0];
    expect(copyChild).not.toBe(P1);
  });
});

describe('updateAttrs', () => {
  it('changes one attribute, deletes undefined ones, and undoes', () => {
    const m = makeEditor([{ id: H1, type: 'core/heading', attrs: { text: text('Title'), level: 2, extra: 1 } }]);
    roundTrip(m, () => m.a.updateAttrs(H1, { level: 3, extra: undefined }));
    expect(m.s().byId[H1]?.attrs).toEqual({ text: text('Title'), level: 3 });
  });

  it('keeps other block records as the same objects', () => {
    const m = makeEditor([para(P1, 'a'), para(P2, 'b')]);
    const other = m.s().byId[P2];
    m.a.updateAttrs(P1, { text: text('changed') });
    expect(m.s().byId[P2]).toBe(other);
  });
});

describe('replaceBlocks, transform, group and ungroup', () => {
  it('replaces two siblings with one block', () => {
    const m = makeEditor([para(P1, 'a'), para(P2, 'b'), para(P3, 'c')]);
    roundTrip(m, () => expect(m.a.replaceBlocks([P2, P1], [heading(H1, 'h')]).ok).toBe(true));
    expect(outline(m)).toEqual(['heading:h', 'paragraph:c']);
  });

  it('transforms a paragraph into a heading, keeping its text and id', () => {
    const m = makeEditor([para(P1, 'keep me')]);
    roundTrip(m, () => expect(m.a.transform([P1], 'core/heading')).toEqual({ ok: true, ids: [P1] }));
    expect(m.s().byId[P1]?.type).toBe('core/heading');
    expect(plain(m.s().byId[P1]?.attrs['text'])).toBe('keep me');
  });

  it('refuses a transform the definition does not have', () => {
    const m = makeEditor([para(P1, 'x')]);
    expect(m.a.transform([P1], 'core/list')).toMatchObject({ ok: false, reason: 'no_transform' });
  });

  it('groups siblings and ungroups them again', () => {
    const m = makeEditor([para(P1, 'a'), para(P2, 'b'), para(P3, 'c')]);
    let groupId = '';
    roundTrip(m, () => {
      const r = m.a.group([P2, P1], 'core/group');
      expect(r.ok).toBe(true);
      if (r.ok) groupId = r.ids[0] as string;
    });
    expect(outline(m)).toEqual(['group', '  paragraph:a', '  paragraph:b', 'paragraph:c']);
    roundTrip(m, () => expect(m.a.ungroup(groupId)).toEqual({ ok: true, ids: [P1, P2] }));
    expect(outline(m)).toEqual(['paragraph:a', 'paragraph:b', 'paragraph:c']);
  });

  it('refuses to ungroup columns into the page', () => {
    const m = makeEditor([columns(C1, [[para(P1)], []])]);
    expect(m.a.ungroup(C1)).toMatchObject({ ok: false, reason: 'not_allowed' });
  });
});

describe('splitText', () => {
  it('moves the text after the caret into a new paragraph', () => {
    const m = makeEditor([para(P1, 'Hello world')]);
    let res;
    roundTrip(m, () => {
      res = m.a.splitText(P1, 'text', 5);
    });
    expect(outline(m)).toEqual(['paragraph:Hello', 'paragraph: world']);
    expect(res).toMatchObject({ ok: true, caret: { attr: 'text', target: 'start' } });
  });

  it('keeps marks on both halves', () => {
    const m = makeEditor([{ id: P1, type: 'core/paragraph', attrs: { text: text('boldtext', ['bold']) } }]);
    m.a.splitText(P1, 'text', 4);
    const second = m.s().children['root']?.[1] as string;
    expect(m.s().byId[P1]?.attrs['text']).toEqual(text('bold', ['bold']));
    expect(m.s().byId[second]?.attrs['text']).toEqual(text('text', ['bold']));
  });

  it('splits a heading into a heading and a paragraph', () => {
    const m = makeEditor([heading(H1, 'TitleRest')]);
    m.a.splitText(H1, 'text', 5);
    expect(outline(m)).toEqual(['heading:Title', 'paragraph:Rest']);
  });

  it('puts an empty paragraph before when the caret is at the start', () => {
    const m = makeEditor([heading(H1, 'Title')]);
    const r = m.a.splitText(H1, 'text', 0);
    expect(outline(m)).toEqual(['paragraph:', 'heading:Title']);
    expect(r).toMatchObject({ ok: true, caret: { id: H1, target: 'start' } });
  });

  it('counts hard breaks and tokens as one', () => {
    const m = makeEditor([
      {
        id: P1,
        type: 'core/paragraph',
        attrs: { text: [{ type: 'text', text: 'ab' }, { type: 'hardBreak' }, { type: 'token', attrs: { name: 'core/year' } }, { type: 'text', text: 'cd' }] },
      },
    ]);
    m.a.splitText(P1, 'text', 4);
    const second = m.s().children['root']?.[1] as string;
    expect(m.s().byId[P1]?.attrs['text']).toHaveLength(3);
    expect(plain(m.s().byId[second]?.attrs['text'])).toBe('cd');
  });

  it('ends a list at an empty item and carries the items after it into a new list', () => {
    const L = bid('list1');
    const m = makeEditor([list(L, ['one', '', 'three'])]);
    roundTrip(m, () => expect(m.a.splitText(L, 'items', 1).ok).toBe(true));
    const [first, p, rest] = m.editor.toDoc().blocks;
    expect((first?.attrs['items'] as ListJSON).content).toHaveLength(1);
    expect(p?.type).toBe('core/paragraph');
    expect(rest?.type).toBe('core/list');
    expect((rest?.attrs['items'] as ListJSON).content).toHaveLength(1);
  });

  it('turns a list of one empty item into a paragraph', () => {
    const L = bid('list1');
    const m = makeEditor([list(L, [''])]);
    m.a.splitText(L, 'items', 0);
    expect(outline(m)).toEqual(['paragraph:']);
  });

  it('leaves a quote at an empty last paragraph', () => {
    const Q = bid('quote1');
    const body: Paragraphs = [{ type: 'paragraph', content: text('said') }, { type: 'paragraph' }];
    const m = makeEditor([{ id: Q, type: 'core/quote', attrs: { body, cite: text('Anna'), variant: 'default' } }]);
    m.a.splitText(Q, 'body', 1);
    const [quote, p] = m.editor.toDoc().blocks;
    expect(quote?.attrs['body']).toEqual([{ type: 'paragraph', content: text('said') }]);
    expect(p?.type).toBe('core/paragraph');
  });

  it('adds an empty paragraph after a block whose field does not split', () => {
    const I = bid('img1');
    const m = makeEditor([image(I)]);
    const r = m.a.splitText(I, 'caption', 0);
    expect(r.ok).toBe(true);
    expect(m.editor.toDoc().blocks.map((b) => b.type)).toEqual(['core/image', 'core/paragraph']);
  });
});

describe('mergeWithPrevious', () => {
  it('joins the text to the previous paragraph and puts the caret at the join', () => {
    const m = makeEditor([para(P1, 'Hello'), para(P2, ' world')]);
    let r;
    roundTrip(m, () => {
      r = m.a.mergeWithPrevious(P2);
    });
    expect(outline(m)).toEqual(['paragraph:Hello world']);
    expect(r).toEqual({ ok: true, ids: [], caret: { id: P1, attr: 'text', target: { fromEnd: 6 } } });
  });

  it('removes an empty block and puts the caret at the end of the previous one', () => {
    const m = makeEditor([heading(H1, 'Title'), para(P2, '')]);
    const r = m.a.mergeWithPrevious(P2);
    expect(outline(m)).toEqual(['heading:Title']);
    expect(r).toMatchObject({ ok: true, caret: { id: H1, attr: 'text', target: 'end' } });
  });

  it('selects an image before it instead of merging', () => {
    const I = bid('img1');
    const m = makeEditor([image(I), para(P2, 'text')]);
    const r = m.a.mergeWithPrevious(P2);
    expect(r).toEqual({ ok: true, ids: [], select: [I] });
    expect(m.editor.history.canUndo()).toBe(false);
  });

  it('removes an empty paragraph after an image and selects the image', () => {
    const I = bid('img1');
    const m = makeEditor([image(I), para(P2, '')]);
    expect(m.a.mergeWithPrevious(P2)).toEqual({ ok: true, ids: [], select: [I] });
    expect(outline(m)).toEqual(['image']);
  });

  it('merges the first list item into the paragraph before and keeps the rest of the list', () => {
    const L = bid('list1');
    const m = makeEditor([para(P1, 'Intro'), list(L, ['one', 'two'])]);
    m.a.mergeWithPrevious(L);
    expect(plain(m.s().byId[P1]?.attrs['text'])).toBe('Introone');
    expect((m.s().byId[L]?.attrs['items'] as ListJSON).content).toHaveLength(1);
  });

  it('appends a paragraph to the last item of a list', () => {
    const L = bid('list1');
    const m = makeEditor([list(L, ['one', 'two']), para(P2, '!')]);
    m.a.mergeWithPrevious(P2);
    const items = m.s().byId[L]?.attrs['items'] as ListJSON;
    expect(plain(items.content[1]?.content[0].content)).toBe('two!');
    expect(m.s().byId[P2]).toBeUndefined();
  });

  it('does nothing for the first block', () => {
    const m = makeEditor([para(P1, 'a')]);
    expect(m.a.mergeWithPrevious(P1)).toEqual({ ok: false, reason: 'not_found' });
    expect(m.ui().notices).toHaveLength(0);
  });
});

describe('setColumnsCount', () => {
  it('adds columns and their ratios', () => {
    const m = makeEditor([columns(C1, [[], []])]);
    roundTrip(m, () => expect(m.a.setColumnsCount(C1, 3).ok).toBe(true));
    expect(m.s().children[C1]).toHaveLength(3);
    expect(m.s().byId[C1]?.attrs['ratios']).toEqual([1, 1, 1]);
  });

  it('moves the blocks of removed columns to the end of the last one left', () => {
    const m = makeEditor([columns(C1, [[para(P1, 'a')], [para(P2, 'b')], [para(P3, 'c')]])]);
    roundTrip(m, () => expect(m.a.setColumnsCount(C1, 2).ok).toBe(true));
    const [, second] = m.s().children[C1] ?? [];
    expect(m.s().children[second as string]).toEqual([P2, P3]);
    expect(m.s().byId[C1]?.attrs['ratios']).toEqual([1, 1]);
  });

  it('stays within the container limits', () => {
    const m = makeEditor([columns(C1, [[], []])]);
    m.a.setColumnsCount(C1, 9);
    expect(m.s().children[C1]).toHaveLength(4);
  });
});

describe('setFields, applyTemplate and replaceDocument', () => {
  it('sets fields as an undoable step', () => {
    const m = makeEditor([para(P1)]);
    roundTrip(m, () => m.a.setFields({ title: 'About us', slug: 'about-us' }));
    expect(m.s().fields.title).toBe('About us');
  });

  it('appends a template with new ids, or replaces the document with it', () => {
    const m = makeEditor([para(P1, 'mine')]);
    const tpl = { v: 1 as const, blocks: [heading(H1, 'From template')] };
    roundTrip(m, () => m.a.applyTemplate(tpl, 'append'));
    expect(outline(m)).toEqual(['paragraph:mine', 'heading:From template']);
    expect(m.s().byId[H1]).toBeUndefined();
    roundTrip(m, () => m.a.applyTemplate(tpl, 'replace'));
    expect(outline(m)).toEqual(['heading:From template']);
  });

  it('restores a revision with its ids as one undo step', () => {
    const m = makeEditor([para(P1, 'now')]);
    roundTrip(m, () => m.a.replaceDocument({ v: 1, blocks: [para(P2, 'then'), para(P3, 'and')] }));
    expect(m.s().children.root).toEqual([P2, P3]);
  });
});
