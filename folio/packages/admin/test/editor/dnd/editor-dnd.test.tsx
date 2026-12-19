// EditorDnd on the canvas (PLAN 12.7): the keyboard path from a block's drag handle, a library item lifted with
// Space, files dropped from the desktop, "Move to" offering the same places as the keyboard path, and a pointer
// drag on a 250-block page that renders the dragged block alone.
import type { Block } from '@folio/shared/schema';
import { act, cleanup, createEvent, fireEvent, render, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '../../../src/app/i18n';
import { Canvas } from '../../../src/editor/canvas/Canvas';
import { EditorDnd } from '../../../src/editor/dnd/EditorDnd';
import { useFileDrop } from '../../../src/editor/dnd/file-drop';
import type { UploadFile } from '../../../src/editor/dnd/files';
import { canvasDndSlots, useLibraryDrag } from '../../../src/editor/dnd/hooks';
import { listSlots, effectiveIndex, movingIds } from '../../../src/editor/dnd/slots';
import { EditorProvider } from '../../../src/editor/store';
import { moveTargets } from '../../../src/editor/toolbar/move-targets';
import { AnnouncerProvider, LiveRegion } from '../../../src/ui';
import { renders, TEST_MODULES } from '../canvas/harness';
import { bid, columns, group, makeEditor, para } from '../store/fixtures';
import { editorI18n } from './catalogs';

const P1 = bid('p1');
const P2 = bid('p2');
const P3 = bid('p3');
const G1 = bid('g1');
const C1 = bid('c1');

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function CanvasWithDnd() {
  const files = useFileDrop();
  return <Canvas slots={canvasDndSlots} {...files} />;
}

function LibraryItem({ type }: { type: string }) {
  const { setNodeRef, listeners, attributes } = useLibraryDrag(type);
  return (
    <button type="button" ref={setNodeRef} {...attributes} {...listeners} data-library={type}>
      {type}
    </button>
  );
}

function renderEditor(blocks: Block[], upload: UploadFile = vi.fn()) {
  const m = makeEditor(blocks, { modules: TEST_MODULES, env: { styles: [] } });
  const view = render(
    <I18nProvider value={editorI18n()}>
      <AnnouncerProvider>
        <EditorProvider editor={m.editor}>
          <EditorDnd uploadFile={upload}>
            <LibraryItem type="core/heading" />
            <CanvasWithDnd />
          </EditorDnd>
        </EditorProvider>
        <LiveRegion />
      </AnnouncerProvider>
    </I18nProvider>,
  );
  const polite = () => document.querySelector('[data-live="polite"]')?.textContent ?? '';
  return { ...m, view, polite };
}

async function flush(ms = 0) {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });
}

const press = (target: Element | Window, key: string) => fireEvent.keyDown(target, { key, code: key === ' ' ? 'Space' : key });

describe('keyboard drag on the canvas', () => {
  it('lifts a block from its handle, moves it, drops it, and gives focus back to the handle', async () => {
    const h = renderEditor([para(P1, 'one'), para(P2, 'two'), para(P3, 'three')]);
    act(() => h.ui().selectBlocks([P1], { anchor: P1 }));
    const handle = await waitFor(() => {
      const found = document.querySelector<HTMLElement>(`[data-fo-handle="${P1}"]`);
      if (found === null) throw new Error('no handle');
      return found;
    });
    expect(handle.getAttribute('aria-roledescription')).toBe('movable block');
    act(() => handle.focus());
    press(handle, ' ');
    expect(h.ui().drag?.source).toEqual({ kind: 'blocks', ids: [P1] });
    expect(h.ui().drag?.surface).toBe('canvas');
    // The page's text cannot be selected while a block is dragged.
    expect(document.querySelector('[data-fo-canvas]')?.className).toMatch(/noSelect/);
    await flush(80);
    expect(h.polite()).toBe('Picked up Paragraph. Position 1 of 3 on the page.');

    press(window, 'ArrowDown');
    expect(h.ui().drag?.slot).toEqual({ parentId: 'root', index: 2 });
    press(window, 'ArrowDown');
    expect(h.ui().drag?.slot).toEqual({ parentId: 'root', index: 3 });
    // The last slot: one more step stays there.
    press(window, 'ArrowDown');
    expect(h.ui().drag?.slot).toEqual({ parentId: 'root', index: 3 });
    press(window, ' ');
    expect(h.s().children['root']).toEqual([P2, P3, P1]);
    expect(h.ui().selection).toEqual({ kind: 'blocks', ids: [P1], anchor: P1 });
    await flush(80);
    expect(h.polite()).toBe('Paragraph dropped at position 3 of 3 on the page.');
    await waitFor(() => expect(document.activeElement?.getAttribute('data-fo-handle')).toBe(P1));
    // One drop, one undo step.
    act(() => h.editor.undo());
    expect(h.s().children['root']).toEqual([P1, P2, P3]);
  });

  it('takes an arrow pressed right after the lift, and a held Space does not drop the block', async () => {
    const h = renderEditor([para(P1, 'one'), para(P2, 'two'), para(P3, 'three')]);
    act(() => h.ui().selectBlocks([P1], { anchor: P1 }));
    const handle = await waitFor(() => {
      const found = document.querySelector<HTMLElement>(`[data-fo-handle="${P1}"]`);
      if (found === null) throw new Error('no handle');
      return found;
    });
    act(() => handle.focus());
    press(handle, ' ');
    // No timer runs in between: a busy page can deliver the next key before any timeout fires.
    press(window, 'ArrowDown');
    expect(h.ui().drag?.slot).toEqual({ parentId: 'root', index: 2 });
    // The lifting Space, still held, repeats; it neither drops nor scrolls the page.
    const repeat = createEvent.keyDown(window, { key: ' ', code: 'Space', repeat: true });
    fireEvent(window, repeat);
    expect(repeat.defaultPrevented).toBe(true);
    expect(h.ui().drag?.slot).toEqual({ parentId: 'root', index: 2 });
    press(window, ' ');
    expect(h.ui().drag).toBeNull();
    expect(h.s().children['root']).toEqual([P2, P1, P3]);
    await flush(80);
  });

  it('inserts a library block lifted with Space at the slot chosen with the arrows', async () => {
    const h = renderEditor([para(P1, 'one'), para(P2, 'two')]);
    const item = document.querySelector<HTMLElement>('[data-library="core/heading"]') as HTMLElement;
    act(() => item.focus());
    press(item, ' ');
    expect(h.ui().drag?.source).toEqual({ kind: 'library', type: 'core/heading' });
    expect(h.ui().drag?.slot).toEqual({ parentId: 'root', index: 0 });
    await flush(80);
    expect(h.polite()).toBe('Picked up Heading.');
    press(window, 'ArrowDown');
    press(window, 'Enter');
    const kids = h.s().children['root'] ?? [];
    expect(kids).toHaveLength(3);
    expect(h.s().byId[kids[1] as string]?.type).toBe('core/heading');
    await flush(80);
    expect(h.polite()).toBe('Heading dropped at position 2 of 3 on the page.');
  });
});

describe('files from the desktop', () => {
  /** Block rects stacked 100 px high in document order; the page's drop area holds them all. */
  function layout(order: () => string[]) {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      const id = this.getAttribute('data-block-id');
      if (id !== null) {
        const i = order().indexOf(id);
        return new DOMRect(0, i * 100, 800, 100);
      }
      if (this.classList.contains('fo-content')) return new DOMRect(0, 0, 800, 1000);
      return new DOMRect(0, 0, 0, 0);
    });
  }

  function fileDrag(type: 'dragOver' | 'drop', target: Element, files: File[], y: number) {
    const dataTransfer = {
      files,
      items: files.map((f) => ({ kind: 'file', type: f.type })),
      types: ['Files'],
      dropEffect: 'none',
    };
    // jsdom has no DragEvent, so the pointer position is set on the plain event.
    const event = createEvent[type](target, { dataTransfer });
    Object.defineProperty(event, 'clientX', { value: 400 });
    Object.defineProperty(event, 'clientY', { value: y });
    fireEvent(target, event);
  }

  it('inserts an image block at the pointer, uploads the file and sets its mediaId', async () => {
    const upload = vi.fn<UploadFile>(async () => ({ id: 41, mime: 'image/png' }));
    const h = renderEditor([para(P1, 'one'), para(P2, 'two')], upload);
    layout(() => [...(h.s().children['root'] ?? [])]);
    const canvas = document.querySelector('[data-fo-canvas]') as Element;
    const file = new File(['x'], 'photo.png', { type: 'image/png' });

    fileDrag('dragOver', canvas, [file], 150);
    const line = document.querySelector('[data-drop-indicator]');
    expect(line?.getAttribute('data-parent')).toBe('root');
    expect(line?.getAttribute('data-index')).toBe('2');

    fileDrag('drop', canvas, [file], 150);
    const kids = h.s().children['root'] ?? [];
    expect(kids).toHaveLength(3);
    const inserted = kids[2] as string;
    expect(h.s().byId[inserted]?.type).toBe('core/image');
    expect(upload).toHaveBeenCalledWith(file, { attachTo: 7 });
    await waitFor(() => expect(h.s().byId[inserted]?.attrs['mediaId']).toBe(41));
    expect(document.querySelector('[data-drop-indicator]')).toBeNull();
  });

  it('keeps the block and shows a notice when the upload fails', async () => {
    const upload = vi.fn<UploadFile>(async () => {
      throw new Error('offline');
    });
    const h = renderEditor([para(P1, 'one')], upload);
    layout(() => [...(h.s().children['root'] ?? [])]);
    const canvas = document.querySelector('[data-fo-canvas]') as Element;
    fileDrag('drop', canvas, [new File(['x'], 'photo.jpg', { type: 'image/jpeg' })], 20);
    const first = (h.s().children['root'] ?? [])[0] as string;
    expect(h.s().byId[first]?.type).toBe('core/image');
    await waitFor(() => expect(h.ui().notices.map((n) => n.key)).toContain('editor.files.upload_failed'));
  });
});

describe('a pointer drag on a 250-block page', () => {
  /** Blocks stacked 40 px high in document order, in a page whose drop area holds them all. */
  function stacked(order: () => string[]) {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      const id = this.getAttribute('data-block-id');
      if (id !== null) return new DOMRect(0, order().indexOf(id) * 40, 800, 40);
      if (this.classList.contains('fo-content')) return new DOMRect(0, 0, 800, 250 * 40);
      return new DOMRect(0, 0, 0, 0);
    });
  }

  const pointer = (type: 'pointerDown' | 'pointerMove' | 'pointerUp', target: Element | Document, x: number, y: number) =>
    fireEvent[type](target, { button: 0, isPrimary: true, clientX: x, clientY: y });

  // dnd-kit's context changes several times while a drag starts and ends, and each change renders every
  // useDraggable and useDroppable again. A block's draggable lives in a small component of its own, so those
  // renders stop there and the 250 blocks are not rendered with it (PLAN 12.1: drags stay smooth with 250 blocks).
  it('renders only the dragged block when the drag starts, moves and drops', async () => {
    const ids = Array.from({ length: 250 }, (_, i) => bid(`n${String(i).padStart(3, '0')}`));
    renders.clear();
    const h = renderEditor(ids.map((id, i) => para(id, `Paragraph ${i}`)));
    stacked(() => [...(h.s().children['root'] ?? [])]);
    expect(renders.size).toBe(250);
    const moved = ids[2] as string;
    act(() => h.ui().setHovered(moved));
    const handle = document.querySelector(`[data-fo-handle="${moved}"]`) as HTMLElement;
    expect(handle).not.toBeNull();

    renders.clear();
    pointer('pointerDown', handle, 10, 100);
    // Past the 6 px activation distance: the drag starts.
    pointer('pointerMove', document, 14, 108);
    await flush(30);
    expect(h.ui().drag?.source).toEqual({ kind: 'blocks', ids: [moved] });
    expect(document.querySelector('[data-drag-chip]')).not.toBeNull();
    // The dragged block renders once, to fade in place; no other block renders.
    expect([...renders.keys()]).toEqual([moved]);

    renders.clear();
    for (let y = 120; y <= 230; y += 10) pointer('pointerMove', document, 14, y);
    await flush(30);
    const line = document.querySelector('[data-drop-indicator]');
    expect(line?.getAttribute('data-parent')).toBe('root');
    expect(line?.getAttribute('data-index')).toBe('6');
    expect([...renders.keys()]).toEqual([]);

    pointer('pointerUp', document, 14, 230);
    await flush(30);
    expect(h.ui().drag).toBeNull();
    expect((h.s().children['root'] ?? []).indexOf(moved)).toBe(5);
    // The drop renders the moved block (no longer faded, now selected) and the first block, which hands the
    // page's one tab stop to the selection. No other block renders.
    expect([...renders.keys()].sort()).toEqual([ids[0] as string, moved]);
  });
});

describe('"Move to" and the keyboard path', () => {
  /** The places the keyboard path reaches, without the blocks' own place, as `parent:index` in the old order. */
  function keyboardPlaces(h: ReturnType<typeof makeEditor>, ids: string[]): string[] {
    const rules = { state: h.s(), registry: h.editor.registry };
    const dragged = { kind: 'move', ids } as const;
    const { slots, origin } = listSlots(rules, dragged);
    const moving = movingIds(rules, dragged);
    return slots
      .filter((_, i) => i !== origin)
      .map((s) => `${s.parentId}:${effectiveIndex(rules, s, moving)}`)
      .sort();
  }

  function menuPlaces(h: ReturnType<typeof makeEditor>, ids: string[]): string[] {
    const rules = { state: h.s(), registry: h.editor.registry };
    const moving = movingIds(rules, { kind: 'move', ids });
    return moveTargets(h.s(), h.editor.registry, ids)
      .flatMap((t) => t.positions.map((index) => `${t.parentId}:${effectiveIndex(rules, { parentId: t.parentId, index }, moving)}`))
      .sort();
  }

  it.each([
    ['a paragraph on the page', () => makeEditor([para(P1), group(G1, [para(P2)]), para(P3)]), [P1]],
    ['a group', () => makeEditor([para(P1), group(G1, [para(P2)]), para(P3)]), [G1]],
    ['two siblings', () => makeEditor([para(P1), para(P2), para(P3), group(G1, [])]), [P1, P2]],
    ['a paragraph in a column', () => makeEditor([para(P1), columns(C1, [[para(P2)], [para(P3)]])]), [P2]],
  ])('offer the same places for %s', (_name, make, ids) => {
    const h = make();
    expect(menuPlaces(h, ids)).toEqual(keyboardPlaces(h, ids));
  });
});
