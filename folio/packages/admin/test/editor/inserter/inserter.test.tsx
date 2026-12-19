// The inserter (PLAN 12.8): block search by title and keywords, the insertion point, the most used and recent
// blocks, the library panel and its Media tab, and the quick inserter.
import type { Translate } from '@folio/shared/i18n';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  LibraryPanel,
  QuickInserter,
  USAGE_STORAGE_KEY,
  insertBlockType,
  insertableDefs,
  insertionPoint,
  mostUsed,
  openLibrary,
  quickItems,
  readUsage,
  recordUsage,
  searchDefs,
  usageStore,
} from '../../../src/editor/inserter';
import { EditorProvider } from '../../../src/editor/store';
import { bid, columns, makeEditor, para, testDefs } from '../store/fixtures';

const P1 = bid('p1');
const P2 = bid('p2');
const C1 = bid('c1');

const TITLES: Record<string, string> = {
  'blocks.paragraph.title': 'Paragraph',
  'blocks.heading.title': 'Heading',
  'blocks.heading.title.keywords': 'Überschrift, Titel',
  'blocks.list.title': 'List',
  'blocks.quote.title': 'Quote',
  'blocks.code.title': 'Code',
  'blocks.table.title': 'Table',
  'blocks.image.title': 'Image',
  'blocks.divider.title': 'Divider',
  'blocks.embed.title': 'Embed',
  'blocks.group.title': 'Group',
  'blocks.section.title': 'Section',
  'blocks.columns.title': 'Columns',
  'blocks.column.title': 'Column',
  'blocks.buttons.title': 'Buttons',
  'blocks.button.title': 'Button',
};
const t: Translate = (key) => TITLES[key] ?? key;

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  localStorage.clear();
  usageStore.setState({ counts: {}, recent: [] });
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

function wrap(h: ReturnType<typeof makeEditor>, children: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <EditorProvider editor={h.editor}>{children}</EditorProvider>
    </QueryClientProvider>,
  );
}

describe('searchDefs', () => {
  const defs = testDefs();

  it('ranks a title prefix above a keyword and a substring', () => {
    expect(searchDefs(defs, t, 'he').map((d) => d.type)[0]).toBe('core/heading');
    expect(searchDefs(defs, t, 'subtitle').map((d) => d.type)).toEqual(['core/heading']);
    expect(searchDefs(defs, t, 'umn').map((d) => d.type)).toEqual(['core/columns', 'core/column']);
  });

  it('matches translated keywords without regard to case or accents', () => {
    expect(searchDefs(defs, t, 'uberschrift').map((d) => d.type)).toEqual(['core/heading']);
    expect(searchDefs(defs, t, 'TITEL').map((d) => d.type)).toEqual(['core/heading']);
  });

  it('keeps every block for an empty search and finds nothing for nonsense', () => {
    expect(searchDefs(defs, t, '  ')).toHaveLength(defs.length);
    expect(searchDefs(defs, t, 'zzqx')).toEqual([]);
  });
});

describe('usage', () => {
  it('orders by inserts, then by the default list', () => {
    const types = ['core/divider', 'core/quote', 'core/paragraph', 'core/image', 'core/heading'];
    expect(mostUsed(types, {}, 3)).toEqual(['core/paragraph', 'core/heading', 'core/image']);
    expect(mostUsed(types, { 'core/divider': 2, 'core/quote': 1 }, 3)).toEqual(['core/divider', 'core/quote', 'core/paragraph']);
  });

  it('keeps counts and recent blocks in localStorage', () => {
    recordUsage('core/quote');
    recordUsage('core/image');
    recordUsage('core/quote');
    expect(readUsage()).toEqual({ counts: { 'core/quote': 2, 'core/image': 1 }, recent: ['core/quote', 'core/image'] });
    localStorage.setItem(USAGE_STORAGE_KEY, '{not json');
    expect(readUsage()).toEqual({ counts: {}, recent: [] });
  });

  it('lists six blocks in the quick inserter', () => {
    const h = makeEditor([para(P1)]);
    const items = quickItems(insertableDefs(h.editor, { parentId: 'root', index: 1 }), {}, t, '');
    expect(items.map((d) => d.type)).toEqual(['core/paragraph', 'core/heading', 'core/image', 'core/list', 'core/quote', 'core/columns']);
  });
});

describe('insertion point', () => {
  it('goes after the selection, at the end without one, and at a + button after Browse all', () => {
    const h = makeEditor([para(P1, 'a'), para(P2, 'b')]);
    expect(insertionPoint(h.editor)).toEqual({ at: { parentId: 'root', index: 2 }, replace: null });
    h.ui().selectBlocks([P1]);
    expect(insertionPoint(h.editor)).toEqual({ at: { parentId: 'root', index: 1 }, replace: null });
    openLibrary(h.editor, { parentId: 'root', index: 0 });
    expect(insertionPoint(h.editor).at).toEqual({ parentId: 'root', index: 0 });
    expect(h.ui().panels.inserter).toBe(true);
  });

  it('replaces the empty paragraph being typed in', () => {
    const h = makeEditor([para(P1, 'a'), para(P2)]);
    h.ui().startTextEditing(P2, 'text', 'start');
    const point = insertionPoint(h.editor);
    expect(point.replace).toBe(P2);
    const id = insertBlockType(h.editor, 'core/heading', point);
    expect(h.s().children['root']).toEqual([P1, id]);
    expect(h.s().byId[id as string]?.type).toBe('core/heading');
    expect(h.ui().selection).toEqual({ kind: 'text', id, attr: 'text' });
    expect(usageStore.getState().recent).toEqual(['core/heading']);
    h.editor.undo();
    expect(h.s().children['root']).toEqual([P1, P2]);
  });

  it('offers only what the parent allows', () => {
    const h = makeEditor([columns(C1, [[], []])]);
    const root = insertableDefs(h.editor, { parentId: 'root', index: 1 }).map((d) => d.type);
    expect(root).not.toContain('core/column');
    expect(root).not.toContain('core/button');
    const column = h.s().children[C1]?.[0] as string;
    const inside = insertableDefs(h.editor, { parentId: column, index: 0 }).map((d) => d.type);
    expect(inside).toContain('core/paragraph');
    expect(inside).not.toContain('core/columns');
    expect(inside).not.toContain('core/section');
  });
});

describe('LibraryPanel', () => {
  it('lists blocks by category, searches, and inserts on click', async () => {
    const h = makeEditor([para(P1, 'a')]);
    h.ui().selectBlocks([P1]);
    h.ui().setPanel('inserter', true);
    wrap(h, <LibraryPanel />);
    const panel = screen.getByRole('complementary', { name: 'Add' });
    expect(within(panel).getByRole('heading', { name: 'Text' })).toBeTruthy();
    expect(within(panel).getByRole('heading', { name: 'Layout' })).toBeTruthy();
    expect(panel.querySelector('[data-fo-inserter-item="core/column"]')).toBeNull();

    fireEvent.change(within(panel).getByRole('searchbox'), { target: { value: 'divider' } });
    await waitFor(() => expect(panel.querySelectorAll('[data-fo-inserter-item]')).toHaveLength(1));
    fireEvent.click(panel.querySelector('[data-fo-inserter-item="core/divider"]') as HTMLElement);
    const ids = h.s().children['root'] ?? [];
    expect(ids).toHaveLength(2);
    expect(h.s().byId[ids[1] as string]?.type).toBe('core/divider');
    expect(h.ui().selection).toMatchObject({ kind: 'blocks', ids: [ids[1]] });
  });

  it('lists the media library and inserts an image with its alt text', async () => {
    fetchMock.mockImplementation(async (input) => {
      const url = String(input);
      if (url.startsWith('/api/v1/media')) {
        return json(200, {
          items: [
            {
              id: 41,
              kind: 'image',
              mime: 'image/jpeg',
              url: '/uploads/2026/12/harbour.jpg',
              originalName: 'harbour.jpg',
              width: 1200,
              height: 800,
              filesize: 1000,
              sizes: {},
              title: 'Harbour',
              alt: 'Boats in a harbour at dawn',
              caption: '',
              description: '',
              focal: { x: 0.5, y: 0.5 },
              edited: false,
              authorId: 1,
              attachedPostId: null,
              createdAt: 0,
            },
          ],
          total: 1,
          page: 1,
          perPage: 30,
        });
      }
      return new Response('', { status: 204 });
    });
    const h = makeEditor([para(P1, 'a')]);
    h.ui().setPanel('inserter', true);
    wrap(h, <LibraryPanel initialTab="media" />);
    const item = await screen.findByRole('button', { name: /Harbour/ });
    fireEvent.click(item);
    const ids = h.s().children['root'] ?? [];
    const block = h.s().byId[ids[1] as string];
    expect(block?.type).toBe('core/image');
    expect(block?.attrs).toMatchObject({ mediaId: 41, alt: 'Boats in a harbour at dawn' });
    const [url] = fetchMock.mock.calls[0] as [string];
    expect(url).toContain('perPage=30');
  });

  it('says the Patterns tab has nothing yet', () => {
    const h = makeEditor([]);
    h.ui().setPanel('inserter', true);
    wrap(h, <LibraryPanel initialTab="patterns" />);
    expect(screen.getByRole('heading', { name: 'No patterns yet' })).toBeTruthy();
  });
});

describe('QuickInserter', () => {
  it('inserts at its slot, and Browse all opens the library at the same slot', () => {
    const h = makeEditor([para(P1, 'a'), para(P2, 'b')]);
    const anchor = document.createElement('button');
    document.body.append(anchor);
    const onClose = vi.fn();
    const view = wrap(h, <QuickInserter at={{ parentId: 'root', index: 1 }} anchor={anchor} onClose={onClose} />);
    const dialog = screen.getByRole('dialog', { name: 'Add a block' });
    expect(dialog.querySelectorAll('[data-fo-inserter-item]')).toHaveLength(6);
    fireEvent.click(dialog.querySelector('[data-fo-inserter-item="core/quote"]') as HTMLElement);
    expect(onClose).toHaveBeenCalled();
    const ids = h.s().children['root'] ?? [];
    expect(h.s().byId[ids[1] as string]?.type).toBe('core/quote');

    view.unmount();
    wrap(h, <QuickInserter at={{ parentId: 'root', index: 0 }} anchor={anchor} onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: 'Browse all' }));
    expect(h.ui().panels.inserter).toBe(true);
    expect(insertionPoint(h.editor).at).toEqual({ parentId: 'root', index: 0 });
    anchor.remove();
  });
});
