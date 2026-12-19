// The container blocks (PLAN 12.4, 12.7): each exposes its child slot through InnerBlocks, so a child added with
// the appender lands in the element the site puts children in. Columns change layout from the toolbar in one
// undo step.
import type { Block } from '@folio/shared/schema';
import { act, cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearMediaCache, primeMedia } from '../../src/blocks/media';
import { ALL_MEDIA, LAKE, block, renderBlocks, text, type BlocksHarness } from './fixtures';

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  fetchMock.mockReset();
  fetchMock.mockImplementation(async () => new Response('', { status: 204 }));
  vi.stubGlobal('fetch', fetchMock);
  clearMediaCache();
  primeMedia(ALL_MEDIA);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function children(h: BlocksHarness, parentId: string): Block[] {
  const s = h.editor.doc.getState();
  return (s.children[parentId] ?? []).map((id) => ({ ...(s.byId[id] as Block) }));
}

/** Clicks the + appender inside a container and returns the new child's id. */
function append(h: BlocksHarness, containerId: string): string {
  const root = h.el(containerId);
  const appender = root.querySelector<HTMLButtonElement>('[data-fo-chrome="appender"]');
  if (appender === null) throw new Error('no appender in the container');
  act(() => {
    fireEvent.click(appender);
  });
  const kids = children(h, containerId);
  const last = kids[kids.length - 1];
  if (last === undefined) throw new Error('nothing was added');
  return last.id;
}

describe('core/section', () => {
  it('puts a new child into .fo-section-inner', () => {
    const section = block('core/section', {}, []);
    const h = renderBlocks([section]);
    const inner = h.el(section.id).querySelector('.fo-section-inner');
    expect(inner).not.toBeNull();
    const child = append(h, section.id);
    expect(h.editor.doc.getState().byId[child]?.type).toBe('core/paragraph');
    expect(h.el(child).parentElement).toBe(h.el(section.id).querySelector('.fo-section-inner'));
  });
});

describe('core/group', () => {
  it('puts a new child straight into the group, where the layout classes apply', () => {
    const group = block('core/group', { layout: 'row' }, []);
    const h = renderBlocks([group]);
    expect(h.el(group.id).classList.contains('fo-layout-row')).toBe(true);
    const child = append(h, group.id);
    expect(h.el(child).parentElement).toBe(h.el(group.id));
  });
});

describe('core/columns', () => {
  it('changes count and widths from the toolbar in one undo step', () => {
    const columns = block('core/columns', {}, [block('core/column', {}, []), block('core/column', {}, [])]);
    const h = renderBlocks([columns]);
    expect(h.el(columns.id).style.getPropertyValue('--fo-cols')).toBe('1fr 1fr');
    const toolbar = screen.getByTestId(`toolbar-${columns.id}`);
    act(() => {
      fireEvent.click(within(toolbar).getByRole('button', { name: 'Column layout' }));
    });
    act(() => {
      fireEvent.click(screen.getByRole('menuitemcheckbox', { name: '3 columns: 25% / 50% / 25%' }));
    });
    expect(children(h, columns.id).map((c) => c.type)).toEqual(['core/column', 'core/column', 'core/column']);
    expect(h.editor.doc.getState().byId[columns.id]?.attrs['ratios']).toEqual([1, 2, 1]);
    expect(h.el(columns.id).style.getPropertyValue('--fo-cols')).toBe('1fr 2fr 1fr');
    // The columns render straight into the grid.
    for (const c of children(h, columns.id)) expect(h.el(c.id).parentElement).toBe(h.el(columns.id));

    act(() => {
      h.editor.undo();
    });
    expect(children(h, columns.id)).toHaveLength(2);
    expect(h.editor.doc.getState().byId[columns.id]?.attrs['ratios']).toEqual([1, 1]);
  });
});

describe('core/column', () => {
  it('puts a new child straight into the column', () => {
    const first = block('core/column', { vAlign: 'center' }, []);
    const columns = block('core/columns', {}, [first, block('core/column', {}, [])]);
    const h = renderBlocks([columns]);
    expect(h.el(first.id).classList.contains('fo-valign-center')).toBe(true);
    const child = append(h, first.id);
    expect(h.editor.doc.getState().parentOf[child]).toBe(first.id);
    expect(h.el(child).parentElement).toBe(h.el(first.id));
  });
});

describe('core/cover', () => {
  it('puts a new child into .fo-cover-inner, above the image and the overlay', () => {
    const cover = block('core/cover', { mediaId: LAKE.id }, []);
    const h = renderBlocks([cover]);
    const root = h.el(cover.id);
    const img = root.querySelector('img.fo-cover-img');
    expect(img?.getAttribute('src')).toBe('/uploads/2026/12/lake-1600.jpg');
    expect(img?.getAttribute('alt')).toBe('');
    expect(root.querySelector('.fo-cover-overlay')?.getAttribute('aria-hidden')).toBe('true');
    const child = append(h, cover.id);
    expect(h.el(child).parentElement).toBe(root.querySelector('.fo-cover-inner'));
  });

  it('removes the background from the toolbar', () => {
    const cover = block('core/cover', { mediaId: LAKE.id }, [block('core/paragraph', { text: text('On top') })]);
    const h = renderBlocks([cover]);
    act(() => {
      fireEvent.click(within(screen.getByTestId(`toolbar-${cover.id}`)).getByRole('button', { name: 'Remove background image' }));
    });
    expect(h.editor.doc.getState().byId[cover.id]?.attrs['mediaId']).toBeNull();
    expect(h.el(cover.id).querySelector('img')).toBeNull();
  });
});

describe('core/buttons', () => {
  it('adds a core/button, its only allowed child, into the row', () => {
    const buttons = block('core/buttons', { justify: 'center' }, []);
    const h = renderBlocks([buttons]);
    const child = append(h, buttons.id);
    expect(h.editor.doc.getState().byId[child]?.type).toBe('core/button');
    const el = h.el(child);
    expect(el.tagName).toBe('A');
    expect(el.classList.contains('fo-button')).toBe(true);
    expect(el.classList.contains('fo-button-fill')).toBe(true);
    expect(el.parentElement).toBe(h.el(buttons.id));
    expect(el.hasAttribute('href')).toBe(false);
  });
});
