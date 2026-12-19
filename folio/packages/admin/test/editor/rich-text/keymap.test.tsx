// The keymap of a live field (PLAN 12.4, 12.14): Enter splits through splitText, Backspace and Delete merge
// through mergeWithPrevious, lists nest with Tab, the arrows cross blocks, and undo goes through the store.
import type { ListJSON } from '@folio/shared/richtext';
import type { Block } from '@folio/shared/schema';
import { act, cleanup, screen } from '@testing-library/react';
import type { Editor as TiptapEditor } from '@tiptap/react';
import { afterEach, describe, expect, it } from 'vitest';
import { liveStore } from '../../../src/editor/rich-text/live';
import { offsetAt } from '../../../src/editor/rich-text/positions';
import { press, renderCanvas, startEditing, type CanvasHarness } from '../canvas/harness';
import { bid, heading, image, list, para, plain, text } from '../store/fixtures';

afterEach(cleanup);

const P1 = bid('p1');
const P2 = bid('p2');
const H1 = bid('h1');
const I1 = bid('i1');
const L1 = bid('l1');
const Q1 = bid('q1');

const rootIds = (h: CanvasHarness) => h.s().children['root'] ?? [];
const textOf = (h: CanvasHarness, id: string, attr = 'text') => plain(h.s().byId[id]?.attrs[attr]);
const itemsOf = (h: CanvasHarness, id: string) => h.s().byId[id]?.attrs['items'] as ListJSON;
const itemTexts = (l: ListJSON) => l.content.map((i) => plain(i.content[0].content));
const caret = (tt: TiptapEditor) => offsetAt(tt.state.doc, tt.state.selection.from);

function live(h: CanvasHarness): TiptapEditor {
  const tt = h.live();
  if (tt === null) throw new Error('no live editor');
  return tt;
}

/** Puts the caret at the start of the text block that reads `s`. */
function caretBefore(tt: TiptapEditor, s: string): void {
  let pos = -1;
  tt.state.doc.descendants((node, at) => {
    if (pos < 0 && node.isTextblock && node.textContent === s) pos = at + 1;
    return pos < 0;
  });
  if (pos < 0) throw new Error(`no text block "${s}"`);
  act(() => {
    tt.commands.setTextSelection(pos);
  });
}

function quote(id: string, body: string[], cite: string): Block {
  return {
    id,
    type: 'core/quote',
    attrs: { body: body.map((s) => (s === '' ? { type: 'paragraph' } : { type: 'paragraph', content: text(s) })), cite: text(cite) },
  };
}

describe('Enter', () => {
  it('splits a paragraph at the caret, moves the caret to the new block, and one undo joins it again', () => {
    const h = renderCanvas([para(P1, 'Hello world'), para(P2, 'Second')]);
    const tt = startEditing(h, P1, 'text', { offset: 5 });
    expect(press(tt, 'Enter')).toBe(true);
    const ids = rootIds(h);
    expect(ids).toHaveLength(3);
    expect([ids[0], ids[2]]).toEqual([P1, P2]);
    const added = ids[1] as string;
    expect(textOf(h, P1)).toBe('Hello');
    expect(textOf(h, added)).toBe(' world');
    expect(h.ui().editingText).toEqual({ id: added, attr: 'text' });
    const next = live(h);
    expect(next.getText()).toBe(' world');
    expect(caret(next)).toBe(0);
    // One live editor on the canvas at a time.
    expect(h.view.container.querySelectorAll('.ProseMirror')).toHaveLength(1);

    press(next, 'z', { mod: true });
    expect(rootIds(h)).toEqual([P1, P2]);
    expect(textOf(h, P1)).toBe('Hello world');
  });

  it('at the start of a non-empty paragraph puts an empty paragraph before it', () => {
    const h = renderCanvas([para(P1, 'Hello')]);
    press(startEditing(h, P1, 'text', 'start'), 'Enter');
    const ids = rootIds(h);
    expect(ids).toHaveLength(2);
    expect(ids[1]).toBe(P1);
    expect(h.s().byId[ids[0] as string]?.type).toBe('core/paragraph');
    expect(textOf(h, ids[0] as string)).toBe('');
    expect(textOf(h, P1)).toBe('Hello');
    expect(h.ui().editingText?.id).toBe(P1);
  });

  it('at the end of a heading adds a paragraph after it', () => {
    const h = renderCanvas([heading(H1, 'Title')]);
    press(startEditing(h, H1, 'text'), 'Enter');
    const [first, added] = rootIds(h);
    expect(first).toBe(H1);
    expect(h.s().byId[added as string]?.type).toBe('core/paragraph');
    expect(h.ui().editingText).toEqual({ id: added, attr: 'text' });
  });

  it('in an image caption adds a paragraph after the image and keeps the caption', () => {
    const img = image(I1);
    img.attrs['caption'] = text('Moss');
    const h = renderCanvas([img]);
    press(startEditing(h, I1, 'caption'), 'Enter');
    const [first, added] = rootIds(h);
    expect(first).toBe(I1);
    expect(textOf(h, I1, 'caption')).toBe('Moss');
    expect(h.s().byId[added as string]?.type).toBe('core/paragraph');
    expect(h.ui().editingText).toEqual({ id: added, attr: 'text' });
  });

  it('splits a list item, and on an empty last item leaves the list for a new paragraph', () => {
    const h = renderCanvas([list(L1, ['One', 'Two'])]);
    const tt = startEditing(h, L1, 'items');
    press(tt, 'Enter');
    expect(itemTexts(itemsOf(h, L1))).toEqual(['One', 'Two', '']);
    expect(rootIds(h)).toEqual([L1]);

    press(tt, 'Enter');
    expect(itemTexts(itemsOf(h, L1))).toEqual(['One', 'Two']);
    const [, added] = rootIds(h);
    expect(h.s().byId[added as string]?.type).toBe('core/paragraph');
    expect(h.ui().editingText).toEqual({ id: added, attr: 'text' });
  });

  it('on an empty last paragraph of a quote leaves the quote and keeps its citation', () => {
    const h = renderCanvas([quote(Q1, ['Said', ''], 'Anna')]);
    press(startEditing(h, Q1, 'body'), 'Enter');
    const [first, added] = rootIds(h);
    expect(first).toBe(Q1);
    expect(h.s().byId[Q1]?.attrs['body']).toEqual([{ type: 'paragraph', content: text('Said') }]);
    expect(textOf(h, Q1, 'cite')).toBe('Anna');
    expect(h.s().byId[added as string]?.type).toBe('core/paragraph');
  });

  it('with Shift adds a line break inside the block', () => {
    const h = renderCanvas([para(P1, 'Hello')]);
    const tt = startEditing(h, P1, 'text');
    press(tt, 'Enter', { shift: true });
    act(() => {
      tt.commands.insertContent('there');
    });
    expect(rootIds(h)).toEqual([P1]);
    expect(textOf(h, P1)).toBe('Hello\nthere');
  });
});

describe('Backspace', () => {
  it('at the start joins the block to the one before, with the caret at the join', () => {
    const h = renderCanvas([para(P1, 'Hello'), para(P2, ' world')]);
    press(startEditing(h, P2, 'text', 'start'), 'Backspace');
    expect(rootIds(h)).toEqual([P1]);
    expect(textOf(h, P1)).toBe('Hello world');
    expect(h.ui().editingText).toEqual({ id: P1, attr: 'text' });
    expect(caret(live(h))).toBe(5);
  });

  it('in an empty paragraph removes it and moves the caret to the end of the block before', () => {
    const h = renderCanvas([heading(H1, 'Title'), para(P2)]);
    press(startEditing(h, P2, 'text'), 'Backspace');
    expect(rootIds(h)).toEqual([H1]);
    expect(h.ui().editingText).toEqual({ id: H1, attr: 'text' });
    expect(caret(live(h))).toBe(5);
  });

  it('after an image selects the image and changes nothing', () => {
    const h = renderCanvas([image(I1), para(P2, 'Text')]);
    press(startEditing(h, P2, 'text', 'start'), 'Backspace');
    expect(rootIds(h)).toEqual([I1, P2]);
    expect(textOf(h, P2)).toBe('Text');
    expect(h.ui().selection).toEqual({ kind: 'blocks', ids: [I1], anchor: I1 });
    expect(h.ui().editingText).toBeNull();
  });

  it('at the start of a list item joins it to the item before', () => {
    const h = renderCanvas([list(L1, ['One', 'Two'])]);
    const tt = startEditing(h, L1, 'items');
    caretBefore(tt, 'Two');
    press(tt, 'Backspace');
    expect(itemTexts(itemsOf(h, L1))).toEqual(['OneTwo']);
    expect(caret(tt)).toBe(3);
  });

  it('inside the text deletes a character as usual', () => {
    const h = renderCanvas([para(P1, 'Hello'), para(P2, 'Two')]);
    const tt = startEditing(h, P2, 'text');
    expect(press(tt, 'Backspace')).toBe(false);
    expect(rootIds(h)).toEqual([P1, P2]);
  });
});

describe('Delete', () => {
  it('at the end pulls the next block in', () => {
    const h = renderCanvas([para(P1, 'Hello'), para(P2, ' world')]);
    press(startEditing(h, P1, 'text'), 'Delete');
    expect(rootIds(h)).toEqual([P1]);
    expect(textOf(h, P1)).toBe('Hello world');
    expect(caret(live(h))).toBe(5);
  });

  it('before an image selects it', () => {
    const h = renderCanvas([para(P1, 'Hello'), image(I1)]);
    press(startEditing(h, P1, 'text'), 'Delete');
    expect(rootIds(h)).toEqual([P1, I1]);
    expect(h.ui().selection).toMatchObject({ kind: 'blocks', ids: [I1] });
  });
});

describe('Tab in a list', () => {
  it('nests an item under the one before, and Shift+Tab lifts it back', () => {
    const h = renderCanvas([list(L1, ['One', 'Two'])]);
    const tt = startEditing(h, L1, 'items');
    caretBefore(tt, 'Two');
    expect(press(tt, 'Tab')).toBe(true);
    const nested = itemsOf(h, L1);
    expect(itemTexts(nested)).toEqual(['One']);
    expect(itemTexts(nested.content[0]?.content[1] as ListJSON)).toEqual(['Two']);

    expect(press(tt, 'Tab', { shift: true })).toBe(true);
    expect(itemTexts(itemsOf(h, L1))).toEqual(['One', 'Two']);
  });

  it('keeps the first item and the focus where they are', () => {
    const h = renderCanvas([list(L1, ['One', 'Two'])]);
    const tt = startEditing(h, L1, 'items', 'start');
    expect(press(tt, 'Tab')).toBe(true);
    expect(itemTexts(itemsOf(h, L1))).toEqual(['One', 'Two']);
    expect(h.ui().editingText).toEqual({ id: L1, attr: 'items' });
  });

  it('is not handled in a paragraph, so Tab leaves the field', () => {
    const h = renderCanvas([para(P1, 'Hello')]);
    expect(press(startEditing(h, P1, 'text'), 'Tab')).toBe(false);
  });
});

describe('arrows', () => {
  it('cross into the next and previous text blocks at the edges', () => {
    const h = renderCanvas([para(P1, 'One'), para(P2, 'Two')]);
    press(startEditing(h, P1, 'text'), 'ArrowRight');
    expect(h.ui().editingText).toEqual({ id: P2, attr: 'text' });
    expect(caret(live(h))).toBe(0);
    press(live(h), 'ArrowLeft');
    expect(h.ui().editingText).toEqual({ id: P1, attr: 'text' });
    expect(caret(live(h))).toBe(3);
  });

  it('go from a quote body to its citation before the next block', () => {
    const h = renderCanvas([quote(Q1, ['Said'], 'Anna'), para(P2, 'After')]);
    press(startEditing(h, Q1, 'body'), 'ArrowDown');
    expect(h.ui().editingText).toEqual({ id: Q1, attr: 'cite' });
    press(live(h), 'ArrowDown');
    expect(h.ui().editingText).toEqual({ id: P2, attr: 'text' });
  });

  it('select a block without text, and stay put at the start of the document', () => {
    const h = renderCanvas([para(P1, 'One'), image(I1)]);
    const tt = startEditing(h, P1, 'text', 'start');
    expect(press(tt, 'ArrowLeft')).toBe(false);
    expect(h.ui().editingText?.id).toBe(P1);
    act(() => {
      tt.commands.setTextSelection(4);
    });
    press(tt, 'ArrowDown');
    expect(h.ui().selection).toMatchObject({ kind: 'blocks', ids: [I1] });
  });

  it('move inside the text away from the edges', () => {
    const h = renderCanvas([para(P1, 'One'), para(P2, 'Two')]);
    expect(press(startEditing(h, P1, 'text', { offset: 1 }), 'ArrowRight')).toBe(false);
    expect(h.ui().editingText?.id).toBe(P1);
  });
});

describe('other keys', () => {
  it('Escape leaves the text and selects the block', () => {
    const h = renderCanvas([para(P1, 'Hello')]);
    press(startEditing(h, P1, 'text'), 'Escape');
    expect(h.ui().editingText).toBeNull();
    expect(h.ui().selection).toMatchObject({ kind: 'blocks', ids: [P1] });
    expect(h.live()).toBeNull();
    expect(h.view.container.querySelectorAll('.ProseMirror')).toHaveLength(0);
    // The static element that replaced the live one has the focus, for the block keys.
    expect(document.activeElement).toBe(h.el(P1));
  });

  it('Ctrl+A selects the field first and every block the second time', () => {
    const h = renderCanvas([para(P1, 'Hello'), para(P2, 'World')]);
    const tt = startEditing(h, P1, 'text', 'start');
    press(tt, 'a', { mod: true });
    expect(h.ui().editingText?.id).toBe(P1);
    expect(tt.state.selection.empty).toBe(false);
    press(tt, 'a', { mod: true });
    expect(h.ui().selection).toMatchObject({ kind: 'blocks', ids: [P1, P2] });
  });

  it('Ctrl+Z and Ctrl+Shift+Z undo and redo typing through the store', () => {
    const h = renderCanvas([para(P1, 'Hello')]);
    const tt = startEditing(h, P1, 'text');
    act(() => {
      tt.commands.insertContent('!');
    });
    expect(textOf(h, P1)).toBe('Hello!');
    expect(h.editor.history.counts.getState()).toMatchObject({ undo: 1 });
    press(tt, 'z', { mod: true });
    expect(textOf(h, P1)).toBe('Hello');
    expect(live(h).getText()).toBe('Hello');
    press(live(h), 'z', { mod: true, shift: true });
    expect(textOf(h, P1)).toBe('Hello!');
  });

  it('Ctrl+Shift+D duplicates the block while typing', () => {
    const h = renderCanvas([para(P1, 'Hello')]);
    press(startEditing(h, P1, 'text'), 'D', { mod: true, shift: true });
    const ids = rootIds(h);
    expect(ids).toHaveLength(2);
    expect(textOf(h, ids[1] as string)).toBe('Hello');
  });

  it('Ctrl+K opens the link popover', () => {
    const h = renderCanvas([para(P1, 'Hello')]);
    const tt = startEditing(h, P1, 'text');
    act(() => {
      tt.commands.setTextSelection({ from: 1, to: 6 });
    });
    expect(press(tt, 'k', { mod: true })).toBe(true);
    expect(liveStore(h.editor).getState().linkOpen).toBe(true);
    expect(screen.getByRole('dialog', { name: 'Add link' })).toBeTruthy();
    expect(screen.getByLabelText('Address')).toBeTruthy();
  });
});
