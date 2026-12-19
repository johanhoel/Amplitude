// The block toolbar on the canvas (PLAN 12.8): it shows for the selected block, its buttons act on the store, and
// each action undoes in one step.
import { act, cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BlockToolbar } from '../../../src/editor/toolbar/BlockToolbar';
import { renderCanvas } from '../canvas/harness';
import { bid, image, para } from '../store/fixtures';

const P1 = bid('p1');
const P2 = bid('p2');
const P3 = bid('p3');
const I1 = bid('i1');

beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response('', { status: 204 })),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function selectBlock(h: ReturnType<typeof renderCanvas>, id: string) {
  act(() => {
    h.editor.ui.getState().selectBlocks([id], { anchor: id });
  });
}

describe('BlockToolbar', () => {
  it('shows one toolbar for the selected block and moves it down', () => {
    const h = renderCanvas([para(P1, 'One'), para(P2, 'Two')], { slots: { BlockToolbar } });
    expect(screen.queryByRole('toolbar')).toBeNull();
    selectBlock(h, P1);
    const toolbar = screen.getByRole('toolbar');
    expect(within(toolbar).getByRole('button', { name: 'Move up' })).toHaveProperty('disabled', true);
    fireEvent.click(within(toolbar).getByRole('button', { name: 'Move down' }));
    expect(h.s().children['root']).toEqual([P2, P1]);
    act(() => {
      h.editor.undo();
    });
    expect(h.s().children['root']).toEqual([P1, P2]);
  });

  it('duplicates from the more menu', () => {
    const h = renderCanvas([para(P1, 'One')], { slots: { BlockToolbar } });
    selectBlock(h, P1);
    fireEvent.click(screen.getByRole('button', { name: /More options/ }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Duplicate' }));
    expect(h.s().children['root']).toHaveLength(2);
    expect(h.editor.history.counts.getState().undo).toBe(1);
  });

  it('shows the alt text badge for an image without alt text', () => {
    const h = renderCanvas([{ ...image(I1), attrs: { mediaId: 12, alt: '', caption: [] } }], { slots: { BlockToolbar } });
    selectBlock(h, I1);
    expect(screen.getByRole('button', { name: /Image has no alt text/ })).toBeTruthy();
  });
});

describe('the block toolbar in the Tab order (12.8)', () => {
  /** A control before the canvas, as the top bar is on the editor screen. */
  function controlBefore(): HTMLButtonElement {
    const button = document.createElement('button');
    button.textContent = 'Before the canvas';
    document.body.prepend(button);
    return button;
  }

  /** Presses a key on the focused element; true when nothing prevented the browser's own action. */
  function pressOnFocused(key: string, init: { shiftKey?: boolean; altKey?: boolean } = {}): boolean {
    return fireEvent.keyDown(document.activeElement ?? document.body, { key, ...init });
  }

  afterEach(() => {
    document.body.querySelectorAll(':scope > button').forEach((b) => b.remove());
  });

  it('takes the toolbar out of the page order: no control has tabindex 0', () => {
    const h = renderCanvas([para(P1, 'One'), para(P2, 'Two')], { slots: { BlockToolbar } });
    selectBlock(h, P2);
    const controls = within(screen.getByRole('toolbar'))
      .getAllByRole('button')
      .filter((c) => !(c as HTMLButtonElement).disabled);
    expect(controls.length).toBeGreaterThan(2);
    expect(controls.filter((c) => c.tabIndex === 0)).toEqual([]);
  });

  it('Shift+Tab from the block goes to the toolbar, Tab from the toolbar back to the block', () => {
    const h = renderCanvas([para(P1, 'One'), para(P2, 'Two')], { slots: { BlockToolbar } });
    selectBlock(h, P2);
    act(() => h.el(P2).focus());
    expect(pressOnFocused('Tab', { shiftKey: true })).toBe(false);
    const toolbar = screen.getByRole('toolbar');
    expect(toolbar.contains(document.activeElement)).toBe(true);
    expect(document.activeElement?.getAttribute('data-fo-handle')).toBe(P2);

    // The arrows move inside the toolbar; Tab from any control, the last one too, goes back to the block.
    pressOnFocused('End');
    expect(document.activeElement?.getAttribute('aria-label')).toMatch(/More options/);
    expect(pressOnFocused('Tab')).toBe(false);
    expect(document.activeElement).toBe(h.el(P2));

    // Shift+Tab enters at the control used last; Alt+F10 goes to the first control, as before.
    pressOnFocused('Tab', { shiftKey: true });
    expect(document.activeElement?.getAttribute('aria-label')).toMatch(/More options/);
    act(() => h.el(P2).focus());
    expect(pressOnFocused('F10', { altKey: true })).toBe(false);
    expect(document.activeElement?.getAttribute('data-fo-handle')).toBe(P2);
  });

  it('Tab from the stop before the block reaches the toolbar first, and Shift+Tab from the toolbar goes back there', () => {
    const before = controlBefore();
    const h = renderCanvas([para(P1, 'One'), para(P2, 'Two')], { slots: { BlockToolbar } });
    selectBlock(h, P2);
    act(() => before.focus());
    expect(pressOnFocused('Tab')).toBe(false);
    expect(document.activeElement?.getAttribute('data-fo-handle')).toBe(P2);
    expect(pressOnFocused('Tab', { shiftKey: true })).toBe(false);
    expect(document.activeElement).toBe(before);
  });

  it('leaves Tab to the browser away from the block and inside the block', () => {
    const before = controlBefore();
    const h = renderCanvas([para(P1, 'One'), para(P2, 'Two'), para(P3, 'Three')], { slots: { BlockToolbar } });
    selectBlock(h, P3);
    // The canvas has one block stop (the selected one); the control before it is the button, so Tab from the
    // block itself and Shift+Tab from the button are the browser's.
    act(() => h.el(P3).focus());
    expect(pressOnFocused('Tab')).toBe(true);
    act(() => before.focus());
    expect(pressOnFocused('Tab', { shiftKey: true })).toBe(true);
  });
});
