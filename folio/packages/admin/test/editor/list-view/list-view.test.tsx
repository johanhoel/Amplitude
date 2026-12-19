// The list view (PLAN 12.8, 13.11): a WAI-ARIA tree of the blocks, synced with the selection, with collapse,
// the anchor rename, the row menu (Move up, Move down, Move to), Ctrl+Shift+arrows, and the keyboard drag of
// 12.7 through the one DndContext, which renders the lifted row alone among 250.
import type { Block } from '@folio/shared/schema';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '../../../src/app/i18n';
import { EditorDnd } from '../../../src/editor/dnd/EditorDnd';
import { blockLabel } from '../../../src/editor/list-view/labels';
import { ListView } from '../../../src/editor/list-view/ListView';
import { EditorProvider } from '../../../src/editor/store';
import { AnnouncerProvider, LiveRegion } from '../../../src/ui';
import { editorI18n } from '../dnd/catalogs';
import { BlockRegistry } from '@folio/shared/registry';
import { bid, group, heading, makeEditor, para, testDefs } from '../store/fixtures';

const P1 = bid('p1');
const P2 = bid('p2');
const P3 = bid('p3');
const G1 = bid('g1');
const H1 = bid('h1');

// A row calls blockLabel once per render: the spy counts the rows that render.
vi.mock('../../../src/editor/list-view/labels', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../src/editor/list-view/labels')>();
  return { ...actual, blockLabel: vi.fn(actual.blockLabel) };
});

afterEach(() => {
  // A test that fails in the middle of a keyboard drag leaves it on, and the keyboard sensor listens on the window.
  // Escape ends it, so the next test starts without it.
  fireEvent.keyDown(window, { key: 'Escape', code: 'Escape' });
  cleanup();
});

/** The test registry with anchors on headings, as the core heading has them (supports.anchor). */
function anchorRegistry(): BlockRegistry {
  const registry = new BlockRegistry();
  for (const def of testDefs()) registry.register(def.type === 'core/heading' ? { ...def, supports: { anchor: true } } : def);
  return registry;
}

function renderList(blocks: Block[]) {
  const m = makeEditor(blocks, { registry: anchorRegistry() });
  const upload = vi.fn();
  const view = render(
    <I18nProvider value={editorI18n()}>
      <AnnouncerProvider>
        <EditorProvider editor={m.editor}>
          <EditorDnd uploadFile={upload}>
            <ListView />
          </EditorDnd>
        </EditorProvider>
        <LiveRegion />
      </AnnouncerProvider>
    </I18nProvider>,
  );
  const row = (id: string) => {
    const found = view.container.querySelector<HTMLElement>(`[data-fo-row="${id}"]`);
    if (found === null) throw new Error(`no row ${id}`);
    return found;
  };
  const key = (target: HTMLElement, k: string, mods: { shift?: boolean; ctrl?: boolean } = {}) =>
    fireEvent.keyDown(target, { key: k, code: k === ' ' ? 'Space' : k, shiftKey: mods.shift ?? false, ctrlKey: mods.ctrl ?? false });
  const polite = () => document.querySelector('[data-live="polite"]')?.textContent ?? '';
  return { ...m, view, row, key, polite };
}

/** Lets timers run: the announcer writes after 50 ms. */
async function flush(ms = 0) {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });
}

describe('ListView', () => {
  it('shows the blocks as a tree with levels, positions and labels', () => {
    const h = renderList([heading(H1, 'Welcome'), group(G1, [para(P1, 'Inside'), para(P2)]), para(P3, 'Last')]);
    const tree = screen.getByRole('tree', { name: 'List view' });
    expect(tree.getAttribute('aria-multiselectable')).toBe('true');
    const items = within(tree).getAllByRole('treeitem');
    expect(items.map((i) => i.getAttribute('data-fo-row'))).toEqual([H1, G1, P1, P2, P3]);
    expect(screen.getByRole('treeitem', { name: 'Welcome' }).getAttribute('aria-level')).toBe('1');
    expect(screen.getByRole('treeitem', { name: 'Inside' }).getAttribute('aria-level')).toBe('2');
    expect(h.row(P2).getAttribute('aria-posinset')).toBe('2');
    expect(h.row(P2).getAttribute('aria-setsize')).toBe('2');
    expect(h.row(P2).textContent).toContain('Paragraph');
    expect(h.row(G1).getAttribute('aria-expanded')).toBe('true');
    expect(h.row(H1).hasAttribute('aria-expanded')).toBe(false);
    // One Tab stop.
    expect(items.filter((i) => i.tabIndex === 0)).toHaveLength(1);
  });

  it('keeps the rows of a container out of its treeitem, in a group the treeitem owns (WCAG 2.5.3)', () => {
    const h = renderList([group(G1, [para(P1, 'Inside'), para(P2, 'Also inside')])]);
    const container = h.row(G1);
    // The treeitem holds only its own line, so everything it shows is in its name.
    expect(container.textContent).toBe('Group');
    expect(container.querySelector('[data-fo-row]')).toBeNull();
    const groupId = container.getAttribute('aria-owns');
    expect(groupId).toBeTruthy();
    const owned = document.getElementById(groupId ?? '');
    expect(owned?.getAttribute('role')).toBe('group');
    expect(within(owned as HTMLElement).getAllByRole('treeitem').map((i) => i.getAttribute('data-fo-row'))).toEqual([P1, P2]);
    // A closed container owns nothing, so aria-owns never points at a missing element.
    act(() => {
      h.ui().setCollapsed(G1, true);
    });
    expect(h.row(G1).hasAttribute('aria-owns')).toBe(false);
  });

  it('selects on click, a range with Shift and one more with Ctrl', () => {
    const h = renderList([para(P1, 'one'), para(P2, 'two'), para(P3, 'three')]);
    fireEvent.click(h.row(P1));
    expect(h.ui().selection).toEqual({ kind: 'blocks', ids: [P1], anchor: P1 });
    expect(h.row(P1).getAttribute('aria-selected')).toBe('true');
    fireEvent.click(h.row(P3), { shiftKey: true });
    expect(h.ui().selection).toEqual({ kind: 'blocks', ids: [P1, P2, P3], anchor: P1 });
    fireEvent.click(h.row(P2), { ctrlKey: true });
    expect(h.ui().selection).toEqual({ kind: 'blocks', ids: [P1, P3], anchor: P1 });
  });

  it('follows the selection made in the canvas and opens its collapsed ancestors', () => {
    const h = renderList([para(P1), group(G1, [para(P2)])]);
    act(() => {
      h.ui().setCollapsed(G1, true);
    });
    expect(h.view.container.querySelector(`[data-fo-row="${P2}"]`)).toBeNull();
    act(() => {
      h.ui().selectBlocks([P2], { anchor: P2 });
    });
    expect(h.row(P2).getAttribute('aria-selected')).toBe('true');
    expect(h.row(P2).tabIndex).toBe(0);
  });

  it('moves with the arrow keys, opens and closes containers, and goes to the parent', () => {
    const h = renderList([para(P1), group(G1, [para(P2)]), para(P3)]);
    act(() => h.row(P1).focus());
    h.key(h.row(P1), 'ArrowDown');
    expect(document.activeElement).toBe(h.row(G1));
    h.key(h.row(G1), 'ArrowLeft');
    expect(h.row(G1).getAttribute('aria-expanded')).toBe('false');
    expect(h.view.container.querySelector(`[data-fo-row="${P2}"]`)).toBeNull();
    h.key(h.row(G1), 'ArrowDown');
    expect(document.activeElement).toBe(h.row(P3));
    h.key(h.row(P3), 'ArrowUp');
    h.key(h.row(G1), 'ArrowRight');
    expect(h.row(G1).getAttribute('aria-expanded')).toBe('true');
    h.key(h.row(G1), 'ArrowRight');
    expect(document.activeElement).toBe(h.row(P2));
    h.key(h.row(P2), 'ArrowLeft');
    expect(document.activeElement).toBe(h.row(G1));
    h.key(h.row(G1), 'End');
    expect(document.activeElement).toBe(h.row(P3));
    h.key(h.row(P3), 'Home');
    expect(document.activeElement).toBe(h.row(P1));
    expect(h.row(P1).tabIndex).toBe(0);
  });

  it('Enter selects the block and asks the canvas to focus it', () => {
    const h = renderList([para(P1), para(P2)]);
    h.key(h.row(P2), 'Enter');
    expect(h.ui().selection).toEqual({ kind: 'blocks', ids: [P2], anchor: P2 });
    expect(h.ui().focusRequest?.id).toBe(P2);
  });

  it('renames the anchor with F2, refuses an invalid one, and Escape keeps the old one', async () => {
    const h = renderList([heading(H1, 'Welcome')]);
    h.key(h.row(H1), 'F2');
    const input = screen.getByRole('textbox', { name: 'Anchor of Welcome' });
    expect(document.activeElement).toBe(input);
    fireEvent.change(input, { target: { value: '2 bad' } });
    h.key(input, 'Enter');
    expect(within(h.row(H1)).getByRole('alert').textContent).toMatch(/starts with a letter/);
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(h.s().byId[H1]?.attrs['anchor']).toBeUndefined();
    fireEvent.change(input, { target: { value: 'Getting Started' } });
    h.key(input, 'Enter');
    expect(h.s().byId[H1]?.attrs['anchor']).toBe('getting-started');
    expect(screen.queryByRole('textbox')).toBeNull();
    await flush();
    expect(document.activeElement).toBe(h.row(H1));
    expect(h.row(H1).textContent).toContain('getting-started');

    h.key(h.row(H1), 'F2');
    const again = screen.getByRole('textbox');
    fireEvent.change(again, { target: { value: 'other' } });
    h.key(again, 'Escape');
    expect(h.s().byId[H1]?.attrs['anchor']).toBe('getting-started');
  });

  it('does not offer a rename for a block without anchor support', () => {
    const h = renderList([para(P1, 'text')]);
    h.key(h.row(P1), 'F2');
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('moves a block one place with Ctrl+Shift+Down and says where it went', async () => {
    const h = renderList([para(P1, 'one'), para(P2, 'two'), para(P3, 'three')]);
    act(() => h.row(P1).focus());
    h.key(h.row(P1), 'ArrowDown', { ctrl: true, shift: true });
    expect(h.s().children['root']).toEqual([P2, P1, P3]);
    await flush(80);
    expect(h.polite()).toBe('Paragraph moved to position 2 of 3 on the page.');
    expect(document.activeElement).toBe(h.row(P1));
    expect(h.editor.history.counts.getState().undo).toBe(1);
  });

  it('opens the row menu with Shift+F10: Move up, Move down and Move to', async () => {
    const h = renderList([para(P1, 'one'), para(P2, 'two')]);
    h.key(h.row(P2), 'F10', { shift: true });
    const menu = await screen.findByRole('menu');
    expect(within(menu).getByRole('menuitem', { name: 'Move down' }).getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Move up' }));
    expect(h.s().children['root']).toEqual([P2, P1]);

    fireEvent.click(screen.getByRole('button', { name: 'Options for one' }));
    fireEvent.click(within(await screen.findByRole('menu')).getByRole('menuitem', { name: 'Move to' }));
    expect(await screen.findByRole('dialog')).toBeTruthy();
  });

  it('lifts a row with Space, steps through the slots with the arrows, and drops with Space', async () => {
    const h = renderList([para(P1, 'one'), group(G1, [para(P2, 'two')]), para(P3, 'three')]);
    act(() => h.row(P1).focus());
    h.key(h.row(P1), ' ');
    expect(h.ui().drag?.source).toEqual({ kind: 'blocks', ids: [P1] });
    expect(h.ui().drag?.surface).toBe('list');
    await flush(80);
    expect(h.polite()).toBe('Picked up Paragraph. Position 1 of 3 on the page.');

    fireEvent.keyDown(window, { key: 'ArrowDown', code: 'ArrowDown' });
    expect(h.ui().drag?.slot).toEqual({ parentId: G1, index: 0 });
    await flush(80);
    expect(h.polite()).toBe('Paragraph moved to position 1 of 2 in Group.');

    fireEvent.keyDown(window, { key: ' ', code: 'Space' });
    expect(h.ui().drag).toBeNull();
    expect(h.s().children[G1]).toEqual([P1, P2]);
    expect(h.editor.history.counts.getState().undo).toBe(1);
    await flush(80);
    expect(h.polite()).toBe('Paragraph dropped at position 1 of 2 in Group.');
    await waitFor(() => expect(document.activeElement).toBe(h.row(P1)));
  });

  it('drags every selected sibling together and says how many', async () => {
    const h = renderList([para(P1, 'one'), para(P2, 'two'), para(P3, 'three')]);
    fireEvent.click(h.row(P1));
    fireEvent.click(h.row(P2), { shiftKey: true });
    act(() => h.row(P1).focus());
    h.key(h.row(P1), ' ');
    expect(h.ui().drag?.source).toEqual({ kind: 'blocks', ids: [P1, P2] });
    expect(document.querySelector('[data-drag-chip]')?.textContent).toContain('2');
    await flush();
    fireEvent.keyDown(window, { key: 'ArrowDown', code: 'ArrowDown' });
    fireEvent.keyDown(window, { key: 'Enter', code: 'Enter' });
    expect(h.s().children['root']).toEqual([P3, P1, P2]);
    await flush(80);
    expect(h.polite()).toBe('2 blocks dropped at position 2 of 3 on the page.');
  });

  // dnd-kit's context changes several times while a drag starts and ends, and each change renders every
  // useDraggable and useDroppable again. A row's draggable lives in a small component of its own, so the 250 rows
  // do not render with it.
  it('renders only the lifted row when a keyboard drag starts, moves and is canceled among 250 rows', async () => {
    const ids = Array.from({ length: 250 }, (_, i) => bid(`n${String(i).padStart(3, '0')}`));
    const h = renderList(ids.map((id, i) => para(id, `Paragraph ${i}`)));
    const lifted = ids[2] as string;
    const rendered = () => [...new Set(vi.mocked(blockLabel).mock.calls.map((call) => call[2]))];
    act(() => h.row(lifted).focus());
    await flush();

    vi.mocked(blockLabel).mockClear();
    h.key(h.row(lifted), ' ');
    await flush(80);
    expect(h.ui().drag?.source).toEqual({ kind: 'blocks', ids: [lifted] });
    // The lifted row renders to fade in place; no other row renders.
    expect(rendered()).toEqual([lifted]);

    vi.mocked(blockLabel).mockClear();
    fireEvent.keyDown(window, { key: 'ArrowDown', code: 'ArrowDown' });
    fireEvent.keyDown(window, { key: 'ArrowDown', code: 'ArrowDown' });
    expect(h.ui().drag?.slot).toEqual({ parentId: 'root', index: 5 });
    await flush(80);
    expect(rendered()).toEqual([]);

    fireEvent.keyDown(window, { key: 'Escape', code: 'Escape' });
    expect(h.ui().drag).toBeNull();
    await flush(80);
    expect(rendered()).toEqual([lifted]);
    expect(h.s().children['root']).toEqual(ids);
  });

  it('cancels a keyboard drag with Escape and leaves the blocks where they were', async () => {
    const h = renderList([para(P1, 'one'), para(P2, 'two')]);
    act(() => h.row(P2).focus());
    h.key(h.row(P2), ' ');
    await flush();
    fireEvent.keyDown(window, { key: 'ArrowUp', code: 'ArrowUp' });
    fireEvent.keyDown(window, { key: 'Escape', code: 'Escape' });
    expect(h.ui().drag).toBeNull();
    expect(h.s().children['root']).toEqual([P1, P2]);
    await flush(80);
    expect(h.polite()).toBe('Move canceled. Paragraph is back at position 2 of 2 on the page.');
    await waitFor(() => expect(document.activeElement).toBe(h.row(P2)));
  });
});
