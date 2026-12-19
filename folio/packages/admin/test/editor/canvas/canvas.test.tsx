// The canvas (PLAN 12.1, 12.4, 12.6, 12.14): one block re-renders per keystroke on a 250-block page, the shell
// props and the single tab stop, one live editor at a time, the block keys, unknown blocks, server previews, the
// appender and the notices.
import type { Block } from '@folio/shared/schema';
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { createPortal } from 'react-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { previewHash } from '../../../src/editor/canvas/ServerPreview';
import { resetRefusedFeatures } from '../../../src/editor/features';
import { bid, doc, group, image, para, plain, text } from '../store/fixtures';
import { renderCanvas, renders, startEditing, TEST_MODULES, type CanvasHarness } from './harness';

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  fetchMock.mockReset();
  // Token lookups and anything else default to an empty answer.
  fetchMock.mockImplementation(async () => new Response('', { status: 204 }));
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  resetRefusedFeatures();
});

/** An editor context from a server that serves block previews (editor/features.ts). */
const PREVIEWS_SERVED = { features: { blockRender: true } };

const P1 = bid('p1');
const P2 = bid('p2');
const P3 = bid('p3');
const G1 = bid('g1');
const I1 = bid('i1');
const U1 = bid('u1');
const C1 = bid('c1');

const rootIds = (h: CanvasHarness) => h.s().children['root'] ?? [];

function key(target: HTMLElement, k: string, mods: { ctrl?: boolean; shift?: boolean; alt?: boolean; code?: string } = {}) {
  fireEvent.keyDown(target, { key: k, code: mods.code, ctrlKey: mods.ctrl ?? false, shiftKey: mods.shift ?? false, altKey: mods.alt ?? false });
}

describe('a long page', () => {
  it('renders 250 blocks and re-renders only the block being typed in', () => {
    const blocks = Array.from({ length: 250 }, (_, i) => para(bid(`n${String(i).padStart(3, '0')}`), `Paragraph ${i}`));
    const h = renderCanvas(blocks);
    expect(h.view.container.querySelectorAll('[data-block-id]')).toHaveLength(250);
    expect(renders.size).toBe(250);

    const target = blocks[120]?.id as string;
    const tt = startEditing(h, target, 'text');
    renders.clear();
    for (const ch of 'typing') {
      act(() => {
        tt.commands.insertContent(ch);
      });
    }
    expect([...renders.keys()]).toEqual([target]);
    expect(plain(h.s().byId[target]?.attrs['text'])).toBe('Paragraph 120typing');
    // Six keystrokes, one undo step.
    expect(h.editor.history.counts.getState().undo).toBe(1);
  });
});

describe('content direction', () => {
  it('lays the content out in the direction of its language, as the site does', () => {
    const rtl = renderCanvas([], {}, { load: { doc: doc(para(P1, 'مرحبا')), postId: 7, postType: 'page', lang: 'ar' } });
    const region = rtl.view.container.querySelector('.fo-content');
    expect(region?.getAttribute('lang')).toBe('ar');
    expect(region?.getAttribute('dir')).toBe('rtl');
    cleanup();
    const ltr = renderCanvas([para(P1, 'Hello')]);
    expect(ltr.view.container.querySelector('.fo-content')?.getAttribute('dir')).toBe('ltr');
  });
});

describe('block shell', () => {
  it('gives each block a labeled document role and keeps one tab stop that follows the selection', () => {
    const h = renderCanvas([para(P1, 'One'), para(P2, 'Two')]);
    expect(h.el(P1).getAttribute('role')).toBe('document');
    expect(h.el(P1).getAttribute('aria-label')).toMatch(/block$/);
    expect([h.el(P1).tabIndex, h.el(P2).tabIndex]).toEqual([0, -1]);
    act(() => {
      h.editor.ui.getState().selectBlocks([P2]);
    });
    expect([h.el(P1).tabIndex, h.el(P2).tabIndex]).toEqual([-1, 0]);
    expect(h.el(P2).className).toMatch(/selected/);
  });

  it('starts typing where a static field is clicked, with one live editor on the canvas', () => {
    const h = renderCanvas([para(P1, 'One'), para(P2, 'Two')]);
    expect(h.view.container.querySelectorAll('.ProseMirror')).toHaveLength(0);
    fireEvent.click(h.el(P2));
    expect(h.ui().editingText).toEqual({ id: P2, attr: 'text' });
    expect(h.live()?.getText()).toBe('Two');
    fireEvent.click(h.el(P1));
    expect(h.ui().editingText).toEqual({ id: P1, attr: 'text' });
    expect(h.view.container.querySelectorAll('.ProseMirror')).toHaveLength(1);
    expect(h.el(P2).textContent).toBe('Two');
  });

  it('keeps links in the content from navigating', () => {
    const linked: Block = { id: P1, type: 'core/paragraph', attrs: { text: [{ type: 'text', text: 'Docs', marks: [{ type: 'link', attrs: { href: 'https://example.com/docs' } }] }], dropCap: false } };
    const h = renderCanvas([linked]);
    const anchor = h.el(P1).querySelector('a[href]');
    expect(anchor).not.toBeNull();
    expect(fireEvent.click(anchor as Element)).toBe(false);
  });

  it('shows text changed from outside in the live editor', () => {
    const h = renderCanvas([para(P1, 'Hello')]);
    const tt = startEditing(h, P1, 'text');
    act(() => {
      h.a.updateAttrs(P1, { text: text('Changed') });
    });
    expect(tt.getText()).toBe('Changed');
    expect(h.ui().editingText?.id).toBe(P1);
  });

  it('ends typing when a drag starts', () => {
    const h = renderCanvas([para(P1, 'Hello'), para(P2, 'World')]);
    startEditing(h, P1, 'text');
    act(() => {
      h.editor.ui.getState().setDrag({ source: { kind: 'blocks', ids: [P2] }, slot: null, overContainer: null, surface: 'canvas' });
    });
    expect(h.ui().editingText).toBeNull();
    expect(h.live()).toBeNull();
  });

  it('keeps the selection when a dialog the block opened is pressed, and clears it on the empty canvas', () => {
    const D1 = bid('d1');
    // A block that opens a dialog through a portal, as the media placeholder opens the media picker.
    const withDialog = {
      ...TEST_MODULES,
      'core/divider': {
        type: 'core/divider',
        Edit: ({ shellProps }: { shellProps: object }) => (
          <>
            <hr {...shellProps} />
            {createPortal(
              <div role="dialog" aria-label="Choose media">
                <span>A media item</span>
              </div>,
              document.body,
            )}
          </>
        ),
      },
    };
    const h = renderCanvas([para(P1, 'One'), { id: D1, type: 'core/divider', attrs: { style: 'line' } }], {}, { modules: withDialog });
    act(() => {
      h.editor.ui.getState().selectBlocks([D1]);
    });
    fireEvent.pointerDown(screen.getByText('A media item'));
    expect(h.ui().selection).toMatchObject({ kind: 'blocks', ids: [D1] });
    fireEvent.pointerDown(h.view.container.querySelector('[data-fo-canvas]') as HTMLElement);
    expect(h.ui().selection.kind).toBe('none');
  });
});

describe('block keys', () => {
  it('move the selection, leave to the parent, remove, and start typing', () => {
    const h = renderCanvas([para(P1, 'One'), group(G1, [para(P2, 'Two'), image(I1)])]);
    act(() => {
      h.editor.ui.getState().selectBlocks([I1], { focus: true });
    });
    key(h.el(I1), 'ArrowUp');
    expect(h.ui().selection).toMatchObject({ kind: 'blocks', ids: [P2] });
    key(h.el(P2), 'Escape');
    expect(h.ui().selection).toMatchObject({ kind: 'blocks', ids: [G1] });
    key(h.el(G1), 'Escape');
    expect(h.ui().selection).toEqual({ kind: 'none' });

    act(() => {
      h.editor.ui.getState().selectBlocks([I1], { focus: true });
    });
    key(h.el(I1), 'Backspace');
    expect(h.s().children[G1]).toEqual([P2]);
    expect(h.ui().selection).toMatchObject({ kind: 'blocks', ids: [P2] });
    key(h.el(P2), 'Enter');
    expect(h.ui().editingText).toEqual({ id: P2, attr: 'text' });
  });

  it('extend the selection with Shift and move blocks with Ctrl+Shift+arrows', () => {
    const h = renderCanvas([para(P1, 'One'), para(P2, 'Two'), para(P3, 'Three')]);
    act(() => {
      h.editor.ui.getState().selectBlocks([P1], { focus: true });
    });
    key(h.el(P1), 'ArrowDown', { shift: true });
    expect(h.ui().selection).toEqual({ kind: 'blocks', ids: [P1, P2], anchor: P1 });
    key(h.el(P1), 'ArrowDown', { ctrl: true, shift: true });
    expect(rootIds(h)).toEqual([P3, P1, P2]);
  });

  it('duplicate with Ctrl+Shift+D, and Ctrl+Z on the canvas undoes it', () => {
    const h = renderCanvas([para(P1, 'One'), para(P2, 'Two')]);
    act(() => {
      h.editor.ui.getState().selectBlocks([P1], { focus: true });
    });
    key(h.el(P1), 'D', { ctrl: true, shift: true });
    expect(rootIds(h)).toHaveLength(3);
    expect(plain(h.s().byId[rootIds(h)[1] as string]?.attrs['text'])).toBe('One');
    key(h.el(P1), 'z', { ctrl: true });
    expect(rootIds(h)).toEqual([P1, P2]);
    key(h.el(P1), 'z', { ctrl: true, shift: true });
    expect(rootIds(h)).toHaveLength(3);
  });

  it('insert a paragraph after with Ctrl+Alt+Y and remove with Shift+Alt+Z', () => {
    const h = renderCanvas([image(I1), para(P2, 'Two')]);
    act(() => {
      h.editor.ui.getState().selectBlocks([I1], { focus: true });
    });
    key(h.el(I1), 'y', { ctrl: true, alt: true, code: 'KeyY' });
    const [, added] = rootIds(h);
    expect(h.s().byId[added as string]?.type).toBe('core/paragraph');
    expect(h.ui().editingText).toEqual({ id: added, attr: 'text' });

    act(() => {
      h.editor.ui.getState().selectBlocks([I1], { focus: true });
    });
    key(h.el(I1), 'Z', { shift: true, alt: true, code: 'KeyZ' });
    expect(rootIds(h)).toEqual([added, P2]);
  });
});

describe('features the server does not serve yet', () => {
  it('ask for no token list while editing text', () => {
    const h = renderCanvas([para(P1, 'One')]);
    startEditing(h, P1, 'text');
    expect(fetchMock.mock.calls.filter(([input]) => String(input).includes('/tokens'))).toHaveLength(0);
  });
});

describe('blocks the canvas cannot edit', () => {
  it('keep an unknown block as it is until the author removes it', () => {
    const unknown: Block = { id: U1, type: 'acme/widget', attrs: { size: 3, label: 'x' }, inner: [para(P3, 'Inside')] };
    const h = renderCanvas([unknown, para(P2, 'After')]);
    expect(screen.getByText(/comes from the plugin acme/)).toBeTruthy();
    expect(screen.getByText('It holds 1 block.')).toBeTruthy();
    expect(h.editor.toDoc().blocks[0]).toEqual(unknown);

    fireEvent.click(screen.getByRole('button', { name: 'Remove block' }));
    expect(rootIds(h)).toEqual([P2]);
    expect(h.ui().selection).toMatchObject({ kind: 'blocks', ids: [P2] });
  });

  it('show a registered block without an edit module through the server, after the pause', async () => {
    fetchMock.mockImplementation(async (input) => {
      if (String(input).includes('/blocks/render')) {
        return new Response(JSON.stringify({ html: '<pre class="fo-code">let a</pre>', styles: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response('', { status: 204 });
    });
    const code: Block = { id: C1, type: 'core/code', attrs: { code: 'let a', language: 'js', wrap: false } };
    renderCanvas([code], {}, { env: { styles: [], context: PREVIEWS_SERVED } });
    expect(screen.getByText('Loading the preview of Code')).toBeTruthy();
    const frame = await screen.findByTitle('Preview of Code', {}, { timeout: 2000 });
    expect(frame.getAttribute('sandbox')).toBe('allow-same-origin');
    expect(frame.getAttribute('srcdoc')).toContain('<pre class="fo-code">let a</pre>');
    const calls = fetchMock.mock.calls.filter(([input]) => String(input).includes('/blocks/render'));
    expect(calls).toHaveLength(1);
    expect(JSON.parse(String(calls[0]?.[1]?.body))).toMatchObject({ block: code, postId: 7, lang: 'en' });
  });

  it('say so when the server preview fails', async () => {
    fetchMock.mockImplementation(async () => new Response('{"error":{"code":"internal","message":""}}', { status: 500 }));
    renderCanvas([{ id: C1, type: 'core/code', attrs: { code: 'broken', language: '', wrap: false } }], {}, { env: { styles: [], context: PREVIEWS_SERVED } });
    expect(await screen.findByText('The preview of Code could not be loaded.', {}, { timeout: 2000 })).toBeTruthy();
  });

  it('ask the server for nothing while it does not serve previews, and say the block shows on the site', async () => {
    renderCanvas([{ id: C1, type: 'core/code', attrs: { code: 'let a', language: 'js', wrap: false } }]);
    expect(screen.getByText('Code shows on the site. The editor cannot preview it yet.')).toBeTruthy();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 450));
    });
    expect(fetchMock.mock.calls.filter(([input]) => String(input).includes('/blocks/render'))).toHaveLength(0);
  });

  it('stop asking after a 501, without an error', async () => {
    fetchMock.mockImplementation(async () => new Response('{"error":{"code":"not_implemented","message":""}}', { status: 501 }));
    renderCanvas([{ id: C1, type: 'core/code', attrs: { code: 'x501', language: '', wrap: false } }], {}, { env: { styles: [], context: PREVIEWS_SERVED } });
    expect(await screen.findByText('Code shows on the site. The editor cannot preview it yet.', {}, { timeout: 2000 })).toBeTruthy();
    expect(screen.queryByText(/could not be loaded/)).toBeNull();
  });

  it('show a note in place of an empty preview, so the block can still be seen', async () => {
    fetchMock.mockImplementation(async () => new Response(JSON.stringify({ html: '  ', styles: [] }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    const h = renderCanvas([{ id: C1, type: 'core/code', attrs: { code: 'empty', language: '', wrap: false } }], {}, { env: { styles: [], context: PREVIEWS_SERVED } });
    expect(await screen.findByText('Code has nothing to show here yet.', {}, { timeout: 2000 })).toBeTruthy();
    expect(h.view.container.querySelector('iframe')).toBeNull();
  });

  it('cache previews by type, language and attributes in any key order', () => {
    const a = previewHash({ type: 'core/code', attrs: { code: 'x', language: 'js' } }, 'en');
    expect(previewHash({ type: 'core/code', attrs: { language: 'js', code: 'x' } }, 'en')).toBe(a);
    expect(previewHash({ type: 'core/code', attrs: { code: 'x', language: 'js' } }, 'sv')).not.toBe(a);
    expect(previewHash({ type: 'core/code', attrs: { code: 'y', language: 'js' } }, 'en')).not.toBe(a);
  });
});

describe('appender and notices', () => {
  it('start an empty page with a paragraph to type in', () => {
    const h = renderCanvas([]);
    fireEvent.click(screen.getByRole('button', { name: 'Start writing or add a block' }));
    const [added] = rootIds(h);
    expect(h.s().byId[added as string]?.type).toBe('core/paragraph');
    expect(h.ui().editingText).toEqual({ id: added, attr: 'text' });
    expect(screen.getByRole('button', { name: 'Add block' })).toBeTruthy();
  });

  it('show a refused action and let the author dismiss it', async () => {
    const h = renderCanvas([para(P1, 'One')]);
    act(() => {
      h.editor.ui.getState().pushNotice({ key: 'editor.notice.too_deep', vars: { max: 8 }, level: 'error' });
    });
    expect(screen.getByText('Blocks can be nested at most 8 levels deep.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    await waitFor(() => expect(screen.queryByText('Blocks can be nested at most 8 levels deep.')).toBeNull());
    expect(h.ui().notices).toEqual([]);
  });
});
