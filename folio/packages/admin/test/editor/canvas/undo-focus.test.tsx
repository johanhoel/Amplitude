// Undo and redo from the keyboard and where focus goes (PLAN 12.3): an undo that removes the block being typed in
// gives focus to the nearest block left, or to the page's add-block button, so the next Ctrl+Shift+Z still
// reaches the editor; Ctrl+Z and Ctrl+Shift+Z also work from the page body and the canvas background on the
// editor screen, but not from a dialog or a text field outside the canvas.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Canvas } from '../../../src/editor/canvas/Canvas';
import { isEditorBackground, undoKeyOf, useDocumentUndoKeys } from '../../../src/editor/canvas/undo-keys';
import { EditorProvider, type Editor } from '../../../src/editor/store';
import { bid, makeEditor, para, plain, text } from '../store/fixtures';
import { press, renderCanvas, startEditing, TEST_MODULES } from './harness';

beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn<typeof fetch>(async () => new Response('', { status: 204 })),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const P1 = bid('p1');
const P2 = bid('p2');

function key(target: Element, k: string, mods: { shift?: boolean } = {}) {
  fireEvent.keyDown(target, { key: k, ctrlKey: true, shiftKey: mods.shift ?? false });
}

describe('focus after an undo that removes the block being typed in', () => {
  it('goes to the block before it, and Ctrl+Shift+Z from there redoes the insert', () => {
    const h = renderCanvas([para(P1, 'One')]);
    act(() => {
      h.editor.ui.getState().selectBlocks([P1], { focus: true });
    });
    fireEvent.keyDown(h.el(P1), { key: 'y', code: 'KeyY', ctrlKey: true, altKey: true });
    const added = h.s().children['root']?.[1] as string;
    expect(h.ui().editingText).toEqual({ id: added, attr: 'text' });

    const tt = h.live();
    if (tt === null) throw new Error('no live editor');
    press(tt, 'z', { mod: true });
    expect(h.s().children['root']).toEqual([P1]);
    expect(document.activeElement).toBe(h.el(P1));

    key(document.activeElement as Element, 'z', { shift: true });
    expect(h.s().children['root']).toEqual([P1, added]);
  });

  it('goes to the add-block button when the page is empty again, and redo works from there', () => {
    const h = renderCanvas([]);
    fireEvent.click(screen.getByRole('button', { name: 'Start writing or add a block' }));
    const tt = startEditing(h, h.s().children['root']?.[0] as string, 'text');
    press(tt, 'z', { mod: true });
    expect(h.s().children['root']).toEqual([]);
    const start = screen.getByRole('button', { name: 'Start writing or add a block' });
    expect(document.activeElement).toBe(start);

    key(start, 'z', { shift: true });
    expect(h.s().children['root']).toHaveLength(1);
  });
});

function Keys({ editor }: { editor: Editor }) {
  useDocumentUndoKeys(editor);
  return null;
}

/** The editor screen's parts that matter here: the canvas in its scroller, a panel input and the hook. */
function renderScreen() {
  const m = makeEditor([para(P1, 'One'), para(P2, 'Two')], { modules: TEST_MODULES, env: { styles: [] } });
  const view = render(
    <EditorProvider editor={m.editor}>
      <Keys editor={m.editor} />
      <aside>
        <input aria-label="Slug" />
        <button type="button">Publish</button>
      </aside>
      <div data-fo-canvas-scroller="" tabIndex={-1}>
        <Canvas />
      </div>
    </EditorProvider>,
  );
  const change = () =>
    act(() => {
      m.a.updateAttrs(P1, { text: text('Changed') });
    });
  const textOfP1 = () => plain(m.s().byId[P1]?.attrs['text']);
  return { ...m, view, change, textOfP1 };
}

describe('Ctrl+Z and Ctrl+Shift+Z on the editor screen', () => {
  it('undo and redo while focus is on the page body', () => {
    const h = renderScreen();
    h.change();
    act(() => {
      key(document.body, 'z');
    });
    expect(h.textOfP1()).toBe('One');
    act(() => {
      key(document.body, 'z', { shift: true });
    });
    expect(h.textOfP1()).toBe('Changed');
    act(() => {
      key(document.body, 'z');
    });
    act(() => {
      fireEvent.keyDown(document.body, { key: 'y', ctrlKey: true });
    });
    expect(h.textOfP1()).toBe('Changed');
  });

  it('undo while focus is on the canvas background', () => {
    const h = renderScreen();
    h.change();
    const scroller = h.view.container.querySelector('[data-fo-canvas-scroller]') as HTMLElement;
    act(() => {
      key(scroller, 'z');
    });
    expect(h.textOfP1()).toBe('One');
    h.change();
    act(() => {
      key(h.view.container.querySelector('[data-fo-canvas]') as HTMLElement, 'z');
    });
    expect(h.textOfP1()).toBe('One');
  });

  it('leave the keys to a text field outside the canvas, a button of another panel and an open dialog', () => {
    const h = renderScreen();
    h.change();
    key(screen.getByLabelText('Slug'), 'z');
    key(screen.getByRole('button', { name: 'Publish' }), 'z');
    expect(h.textOfP1()).toBe('Changed');

    const dialog = document.createElement('div');
    dialog.setAttribute('role', 'dialog');
    document.body.append(dialog);
    key(document.body, 'z');
    expect(h.textOfP1()).toBe('Changed');
    dialog.remove();
    act(() => {
      key(document.body, 'z');
    });
    expect(h.textOfP1()).toBe('One');
  });

  it('stop listening when the editor screen closes', () => {
    const h = renderScreen();
    h.change();
    h.view.unmount();
    key(document.body, 'z');
    expect(h.textOfP1()).toBe('Changed');
  });
});

describe('the undo keys', () => {
  it('read Ctrl or Cmd with Z, Shift+Z and Y, and nothing with Alt', () => {
    expect(undoKeyOf({ key: 'z', ctrlKey: true, metaKey: false, altKey: false, shiftKey: false })).toBe('undo');
    expect(undoKeyOf({ key: 'Z', ctrlKey: false, metaKey: true, altKey: false, shiftKey: true })).toBe('redo');
    expect(undoKeyOf({ key: 'y', ctrlKey: true, metaKey: false, altKey: false, shiftKey: false })).toBe('redo');
    expect(undoKeyOf({ key: 'z', ctrlKey: true, metaKey: false, altKey: true, shiftKey: false })).toBeNull();
    expect(undoKeyOf({ key: 'z', ctrlKey: false, metaKey: false, altKey: false, shiftKey: false })).toBeNull();
  });

  it('count the body and the canvas scroller as the background, and not a field or a block', () => {
    const h = renderScreen();
    expect(isEditorBackground(document.body)).toBe(true);
    expect(isEditorBackground(h.view.container.querySelector('[data-fo-canvas-scroller]'))).toBe(true);
    expect(isEditorBackground(screen.getByLabelText('Slug'))).toBe(false);
    expect(isEditorBackground(h.view.container.querySelector(`[data-block-id="${P1}"]`))).toBe(false);
    expect(isEditorBackground(null)).toBe(false);
  });
});
