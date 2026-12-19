// The inspector sidebar (PLAN 12.8): the Block and Document tabs, the alt text notice that focuses the alt field,
// the style panels from `supports`, and the core block controls.
import { BlockRegistry } from '@folio/shared/registry';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import enEditor from '../../../../../locales/admin/editor/en.json';
import { coreLabelKeys } from '../../../src/editor/inspector/core';
import { Inspector } from '../../../src/editor/inspector/Inspector';
import { nextColor, nextHideOn, nextSpacing } from '../../../src/editor/inspector/StylePanels';
import { withListStart, withListType } from '../../../src/editor/inspector/core/ListInspector';
import { EditorProvider } from '../../../src/editor/store';
import { FieldServicesProvider } from '../../../src/ui';
import { bid, columns, image, list, makeEditor, para, testDefs } from '../store/fixtures';

const P1 = bid('p1');
const I1 = bid('i1');
const C1 = bid('c1');
const L1 = bid('l1');

beforeEach(() => {
  // The media field looks its item up; an empty library is enough here.
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify({ items: [], total: 0, page: 1, perPage: 20 }), { status: 200, headers: { 'Content-Type': 'application/json' } })),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/** The test registry with style supports on the paragraph and alt-text fields on the image. */
function registry(): BlockRegistry {
  const r = new BlockRegistry();
  for (const d of testDefs()) {
    if (d.type === 'core/paragraph') r.register({ ...d, supports: { color: true, spacing: true, anchor: true, className: true, hideOn: true } });
    else if (d.type === 'core/image') r.register({ ...d, defaults: () => ({ mediaId: null, alt: '', decorative: false, caption: [] }) });
    else r.register(d);
  }
  return r;
}

function renderInspector(blocks: Parameters<typeof makeEditor>[0], documentTab?: string) {
  const h = makeEditor(blocks, { registry: registry() });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = render(
    <QueryClientProvider client={queryClient}>
      <EditorProvider editor={h.editor}>
        <Inspector documentTab={documentTab === undefined ? undefined : <p>{documentTab}</p>} />
      </EditorProvider>
    </QueryClientProvider>,
  );
  return { ...h, view };
}

describe('Inspector', () => {
  it('says to select a block, and switches to the Document tab the document panel fills', () => {
    renderInspector([para(P1, 'a')], 'Document fields');
    expect(screen.getByText('Select a block to see its settings.')).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: 'Document' }));
    expect(screen.getByText('Document fields')).toBeTruthy();
  });

  it('closes into the UI store', () => {
    const h = renderInspector([para(P1, 'a')]);
    fireEvent.click(screen.getByRole('button', { name: 'Close settings' }));
    expect(h.ui().panels.inspector).toBe(false);
    expect(screen.queryByRole('complementary')).toBeNull();
  });

  it('shows the alt text notice for an image and focuses the alt field', async () => {
    const h = renderInspector([{ ...image(I1), attrs: { mediaId: 5, alt: '', decorative: false, caption: [] } }]);
    act(() => {
      h.ui().selectBlocks([I1]);
    });
    fireEvent.click(screen.getByRole('button', { name: 'Add alt text' }));
    const alt = document.getElementById(`fo-inspector-${I1}-alt`);
    expect(alt).not.toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(alt));
    fireEvent.change(alt as HTMLElement, { target: { value: 'A red bicycle' } });
    expect(h.s().byId[I1]?.attrs['alt']).toBe('A red bicycle');
    expect(screen.queryByRole('button', { name: 'Add alt text' })).toBeNull();
  });

  it('has no address field for an image saved with an outside address, and choosing a library image clears it', () => {
    // Images come from the media library (4.5); the server refuses a save with a non-empty externalUrl.
    const outside = { ...image(I1), attrs: { mediaId: null, externalUrl: 'https://images.example.com/old.jpg', alt: '', decorative: false, caption: [] } };
    const h = makeEditor([outside], { registry: registry() });
    const Picker = ({ onSelect }: { onSelect(m: { id: number }[]): void }) => (
      <button type="button" onClick={() => onSelect([{ id: 42 }])}>
        Pick from the test picker
      </button>
    );
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={queryClient}>
        <FieldServicesProvider value={{ MediaPicker: Picker as never }}>
          <EditorProvider editor={h.editor}>
            <Inspector />
          </EditorProvider>
        </FieldServicesProvider>
      </QueryClientProvider>,
    );
    act(() => {
      h.ui().selectBlocks([I1]);
    });
    expect(screen.queryByLabelText('Image address')).toBeNull();
    expect(document.getElementById(`fo-inspector-${I1}-externalUrl`)).toBeNull();
    // Without a library image there is no alt text to ask for: the canvas asks for a new image instead.
    expect(screen.queryByRole('button', { name: 'Add alt text' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Choose from the media library' }));
    fireEvent.click(screen.getByRole('button', { name: 'Pick from the test picker' }));
    expect(h.s().byId[I1]?.attrs['mediaId']).toBe(42);
    expect(h.s().byId[I1]?.attrs['externalUrl']).toBe('');
    // One change, one undo step: undo brings both back.
    act(() => {
      h.editor.undo();
    });
    expect(h.s().byId[I1]?.attrs).toMatchObject({ mediaId: null, externalUrl: 'https://images.example.com/old.jpg' });
  });

  it('shows the style panels a block supports and stores a valid anchor only', () => {
    const h = renderInspector([para(P1, 'a')]);
    act(() => {
      h.ui().selectBlocks([P1]);
    });
    expect(screen.getByRole('button', { name: 'Color' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Dimensions' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Typography' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Advanced' }));
    const anchor = screen.getByLabelText('HTML anchor') as HTMLInputElement;
    fireEvent.change(anchor, { target: { value: '1-bad' } });
    expect(h.s().byId[P1]?.attrs['anchor']).toBeUndefined();
    fireEvent.change(anchor, { target: { value: 'intro' } });
    expect(h.s().byId[P1]?.attrs['anchor']).toBe('intro');
    fireEvent.change(anchor, { target: { value: '' } });
    expect(h.s().byId[P1]?.attrs).not.toHaveProperty('anchor');
  });

  it('changes the column count through setColumnsCount', () => {
    const h = renderInspector([columns(C1, [[para(P1, 'a')], []])]);
    act(() => {
      h.ui().selectBlocks([C1]);
    });
    const count = screen.getByLabelText('Columns', { selector: 'input' }) as HTMLInputElement;
    expect(count.value).toBe('2');
    fireEvent.change(count, { target: { value: '3' } });
    expect(h.s().children[C1]).toHaveLength(3);
    expect(h.s().byId[C1]?.attrs['ratios']).toEqual([1, 1, 1]);
  });

  it('switches a list between bulleted and numbered', () => {
    const h = renderInspector([list(L1, ['one', 'two'])]);
    act(() => {
      h.ui().selectBlocks([L1]);
    });
    fireEvent.click(screen.getByRole('radio', { name: 'Numbered' }));
    expect((h.s().byId[L1]?.attrs['items'] as { type: string }).type).toBe('orderedList');
    expect(screen.getByLabelText('Start at')).toBeTruthy();
  });
});

describe('style values', () => {
  it('drops the color attribute once both parts are cleared', () => {
    expect(nextColor(undefined, 'text', 'accent')).toEqual({ text: 'accent' });
    expect(nextColor({ text: 'accent', background: '#ffffff' }, 'text', '')).toEqual({ background: '#ffffff' });
    expect(nextColor({ text: 'accent' }, 'text', '')).toBeUndefined();
  });

  it('fills the other sides of a box with 0 and drops a box that is all default', () => {
    expect(nextSpacing(undefined, 'padding', 0, 'm')).toEqual({ padding: ['m', '0', '0', '0'] });
    expect(nextSpacing({ padding: ['m', '0', '0', '0'] }, 'margin', 1, 'l')).toEqual({ padding: ['m', '0', '0', '0'], margin: ['0', 'l'] });
    expect(nextSpacing({ margin: ['', 'l'] }, 'margin', 1, '')).toBeUndefined();
  });

  it('keeps hideOn in device order and drops it when empty', () => {
    expect(nextHideOn(['desktop', 'mobile'])).toEqual(['mobile', 'desktop']);
    expect(nextHideOn([])).toBeUndefined();
  });

  it('keeps a list start of 1 implicit', () => {
    const items = { type: 'orderedList' as const, attrs: { start: 4 }, content: [] };
    expect(withListStart(items, 1)).not.toHaveProperty('attrs');
    expect(withListType(items, 'bulletList')).not.toHaveProperty('attrs');
  });
});

describe('catalog', () => {
  it('has an English text for every label of the core inspector fields', () => {
    const catalog = enEditor as Record<string, unknown>;
    expect(coreLabelKeys().filter((key) => !(key in catalog))).toEqual([]);
  });
});
