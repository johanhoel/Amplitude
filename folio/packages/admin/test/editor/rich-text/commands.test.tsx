// Paste, input rules and the slash menu through a live field (PLAN 12.4, 12.14): what stays in the field, what
// becomes blocks, and that each change is one undo step.
import type { Inline } from '@folio/shared/richtext';
import { act, cleanup, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { BlockRegistry } from '@folio/shared/registry';
import type { BlockEditProps } from '../../../src/editor/api';
import { insertBlockType } from '../../../src/editor/inserter/insert';
import { paste, press, renderCanvas, startEditing, TEST_MODULES, typeText, type CanvasHarness } from '../canvas/harness';
import { bid, para, plain, testDefs } from '../store/fixtures';

afterEach(cleanup);

const P1 = bid('p1');
const P2 = bid('p2');
const P3 = bid('p3');

const rootIds = (h: CanvasHarness) => h.s().children['root'] ?? [];
const types = (h: CanvasHarness) => rootIds(h).map((id) => h.s().byId[id]?.type);
const textOf = (h: CanvasHarness, id: string | undefined) => plain(h.s().byId[id ?? '']?.attrs['text']);

describe('paste', () => {
  it('keeps plain text in the field, with line breaks as hard breaks', () => {
    const h = renderCanvas([para(P1, 'Hello ')]);
    expect(paste(startEditing(h, P1, 'text'), { text: 'one\ntwo' })).toBe(true);
    expect(rootIds(h)).toEqual([P1]);
    expect(textOf(h, P1)).toBe('Hello one\ntwo');
  });

  it('puts a single pasted paragraph of HTML into the text with its marks', () => {
    const h = renderCanvas([para(P1, 'Hello ')]);
    paste(startEditing(h, P1, 'text'), { html: '<meta charset="utf-8"><p>big <b>news</b></p>', text: 'big news' });
    expect(rootIds(h)).toEqual([P1]);
    expect(h.s().byId[P1]?.attrs['text']).toEqual([
      { type: 'text', text: 'Hello big ' },
      { type: 'text', text: 'news', marks: [{ type: 'bold' }] },
    ] satisfies Inline);
  });

  it('replaces an empty paragraph with the pasted blocks, and one undo brings it back', () => {
    const h = renderCanvas([para(P1, 'Before'), para(P2), para(P3, 'After')]);
    paste(startEditing(h, P2, 'text'), { html: '<h2>Title</h2><p>Body</p><ul><li>a</li><li>b</li></ul>', text: 'Title\nBody\na\nb' });
    expect(types(h)).toEqual(['core/paragraph', 'core/heading', 'core/paragraph', 'core/list', 'core/paragraph']);
    const ids = rootIds(h);
    expect([ids[0], ids[4]]).toEqual([P1, P3]);
    expect(h.ui().editingText).toEqual({ id: ids[3], attr: 'items' });

    h.editor.undo();
    expect(rootIds(h)).toEqual([P1, P2, P3]);
  });

  it('splits a paragraph around pasted blocks in one undo step', () => {
    const h = renderCanvas([para(P1, 'Hello world')]);
    paste(startEditing(h, P1, 'text', { offset: 5 }), { html: '<h2>Title</h2><p>Body</p>', text: 'Title\nBody' });
    const ids = rootIds(h);
    expect(types(h)).toEqual(['core/paragraph', 'core/heading', 'core/paragraph', 'core/paragraph']);
    expect(ids.map((id) => textOf(h, id))).toEqual(['Hello', 'Title', 'Body', ' world']);

    h.editor.undo();
    expect(rootIds(h)).toEqual([P1]);
    expect(textOf(h, P1)).toBe('Hello world');
  });

  it('turns a video URL on an empty paragraph into an embed', () => {
    const h = renderCanvas([para(P1)]);
    paste(startEditing(h, P1, 'text'), { text: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' });
    const [embed] = rootIds(h);
    expect(h.s().byId[embed as string]).toMatchObject({
      type: 'core/embed',
      attrs: { url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', provider: 'youtube', embedId: 'dQw4w9WgXcQ' },
    });
    expect(h.ui().selection).toMatchObject({ kind: 'blocks', ids: [embed] });
  });

  it('links the selected text to a pasted URL, and inserts a linked URL otherwise', () => {
    const h = renderCanvas([para(P1, 'Read more'), para(P2, 'See ')]);
    const tt = startEditing(h, P1, 'text');
    tt.commands.setTextSelection({ from: 6, to: 10 });
    paste(tt, { text: 'https://example.com/more' });
    expect(h.s().byId[P1]?.attrs['text']).toEqual([
      { type: 'text', text: 'Read ' },
      { type: 'text', text: 'more', marks: [{ type: 'link', attrs: { href: 'https://example.com/more' } }] },
    ]);

    paste(startEditing(h, P2, 'text'), { text: 'https://example.com/x' });
    expect(h.s().byId[P2]?.attrs['text']).toEqual([
      { type: 'text', text: 'See ' },
      { type: 'text', text: 'https://example.com/x', marks: [{ type: 'link', attrs: { href: 'https://example.com/x' } }] },
    ]);
  });

  it('tells the author when pasted images need uploading', () => {
    const h = renderCanvas([para(P1, 'Hello')]);
    paste(startEditing(h, P1, 'text'), { images: 2 });
    expect(textOf(h, P1)).toBe('Hello');
    expect(h.ui().notices).toMatchObject([{ key: 'editor.notice.images_need_upload', vars: { count: 2 }, level: 'info' }]);
    expect(screen.getByText(/2 pasted images need uploading/)).toBeTruthy();
  });
});

describe('undo steps in a field', () => {
  it('makes a mark change right after typing its own step, so one undo leaves the text', () => {
    const h = renderCanvas([para(P1)]);
    const tt = startEditing(h, P1, 'text');
    typeText(tt, 'hello world');
    act(() => {
      tt.commands.setTextSelection({ from: 7, to: 12 });
    });
    expect(press(tt, 'b', { mod: true })).toBe(true);
    expect(h.s().byId[P1]?.attrs['text']).toEqual([
      { type: 'text', text: 'hello ' },
      { type: 'text', text: 'world', marks: [{ type: 'bold' }] },
    ]);
    h.editor.undo();
    expect(h.s().byId[P1]?.attrs['text']).toEqual([{ type: 'text', text: 'hello world' }]);
    h.editor.undo();
    expect(textOf(h, P1)).toBe('');
  });

  it('makes pasted text its own step after typing', () => {
    const h = renderCanvas([para(P1)]);
    const tt = startEditing(h, P1, 'text');
    typeText(tt, 'See ');
    paste(tt, { text: 'the harbor' });
    expect(textOf(h, P1)).toBe('See the harbor');
    h.editor.undo();
    expect(textOf(h, P1)).toBe('See ');
  });
});

describe('input rules', () => {
  it('turn "# " at the start of a paragraph into a heading, and undo brings the paragraph back', () => {
    const h = renderCanvas([para(P1, 'Before'), para(P2)]);
    typeText(startEditing(h, P2, 'text'), '## ');
    const [, heading] = rootIds(h);
    expect(h.s().byId[heading as string]).toMatchObject({ type: 'core/heading', attrs: { level: 2 } });
    expect(textOf(h, heading)).toBe('');
    expect(h.ui().editingText).toEqual({ id: heading, attr: 'text' });

    h.editor.undo();
    expect(types(h)).toEqual(['core/paragraph', 'core/paragraph']);
    expect(rootIds(h)[1]).toBe(P2);
  });

  it('turn "---" into a divider with a paragraph after it', () => {
    const h = renderCanvas([para(P1)]);
    typeText(startEditing(h, P1, 'text'), '---');
    expect(types(h)).toEqual(['core/divider', 'core/paragraph']);
    expect(h.ui().editingText).toEqual({ id: rootIds(h)[1], attr: 'text' });
  });

  it('turn "- " into a list', () => {
    const h = renderCanvas([para(P1)]);
    typeText(startEditing(h, P1, 'text'), '- ');
    expect(types(h)).toEqual(['core/list']);
  });

  it('leave text alone after other text', () => {
    const h = renderCanvas([para(P1, 'Hello')]);
    typeText(startEditing(h, P1, 'text'), ' # ');
    expect(types(h)).toEqual(['core/paragraph']);
    expect(textOf(h, P1)).toBe('Hello # ');
  });
});

describe('slash menu', () => {
  it('lists blocks for the query and turns the paragraph into the chosen one', async () => {
    const h = renderCanvas([para(P1)]);
    const tt = startEditing(h, P1, 'text');
    typeText(tt, '/');
    // The suggestion plugin looks the items up asynchronously.
    const all = await screen.findAllByRole('option');
    expect(all.length).toBeGreaterThan(5);
    expect(all.map((o) => o.textContent)).not.toContain('blocks.paragraph.title');
    typeText(tt, 'quo');
    await waitFor(() => expect(within(screen.getByRole('listbox')).getAllByRole('option')).toHaveLength(1));
    const [option] = screen.getAllByRole('option');
    expect(option?.getAttribute('aria-selected')).toBe('true');
    expect(tt.view.dom.getAttribute('aria-expanded')).toBe('true');

    press(tt, 'Enter');
    const [quote] = rootIds(h);
    expect(h.s().byId[quote as string]?.type).toBe('core/quote');
    expect(screen.queryByRole('listbox')).toBeNull();

    h.editor.undo();
    expect(rootIds(h)).toEqual([P1]);
  });

  it('closes on Escape and keeps the text', async () => {
    const h = renderCanvas([para(P1)]);
    const tt = startEditing(h, P1, 'text');
    typeText(tt, '/');
    expect(await screen.findByRole('listbox')).toBeTruthy();
    press(tt, 'Escape');
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(h.ui().editingText?.id).toBe(P1);
    expect(textOf(h, P1)).toBe('/');
  });

  it('selects and focuses a block that does not show its main text yet, so focus stays on the page', async () => {
    // Like the core image: no caption until there is a picture.
    const modules = {
      ...TEST_MODULES,
      'core/image': { type: 'core/image', Edit: ({ shellProps }: BlockEditProps) => <figure {...shellProps} /> },
    };
    const h = renderCanvas([para(P1)], {}, { modules });
    const tt = startEditing(h, P1, 'text');
    typeText(tt, '/');
    await screen.findAllByRole('option');
    typeText(tt, 'ima');
    await waitFor(() => expect(within(screen.getByRole('listbox')).getAllByRole('option')).toHaveLength(1));
    press(tt, 'Enter');
    const [image] = rootIds(h);
    expect(h.s().byId[image as string]?.type).toBe('core/image');
    await waitFor(() => expect(document.activeElement).toBe(h.el(image as string)));
    expect(h.ui().selection).toEqual({ kind: 'blocks', ids: [image], anchor: image });
    expect(h.ui().editingText).toBeNull();
  });

  it('focuses such a block when the inserter adds it, too', async () => {
    const modules = {
      ...TEST_MODULES,
      'core/image': { type: 'core/image', Edit: ({ shellProps }: BlockEditProps) => <figure {...shellProps} /> },
    };
    const h = renderCanvas([para(P1, 'Before')], {}, { modules });
    act(() => h.editor.ui.getState().selectBlocks([P1]));
    const added: string[] = [];
    act(() => {
      added.push(insertBlockType(h.editor, 'core/image') ?? '');
    });
    const [image = ''] = added;
    expect(h.s().byId[image]?.type).toBe('core/image');
    await waitFor(() => expect(document.activeElement).toBe(h.el(image)));
    expect(h.ui().editingText).toBeNull();
  });

  it('puts the caret in the first button of a new Buttons block', async () => {
    const registry = new BlockRegistry();
    for (const d of testDefs()) {
      if (d.type !== 'core/buttons' || d.container === undefined) registry.register(d);
      else registry.register({ ...d, container: { ...d.container, defaultInner: () => [{ id: bid('btn1'), type: 'core/button', attrs: { label: [], href: '' } }] } });
    }
    const h = renderCanvas([para(P1)], {}, { registry });
    const tt = startEditing(h, P1, 'text');
    typeText(tt, '/');
    await screen.findAllByRole('option');
    typeText(tt, 'butt');
    await waitFor(() => expect(within(screen.getByRole('listbox')).getAllByRole('option')).toHaveLength(1));
    press(tt, 'Enter');
    const [buttons] = rootIds(h);
    expect(h.s().byId[buttons as string]?.type).toBe('core/buttons');
    const [button] = h.s().children[buttons as string] ?? [];
    expect(h.ui().editingText).toEqual({ id: button, attr: 'label' });
    const label = h.live();
    expect(label).not.toBeNull();
    expect(document.activeElement).toBe(label?.view.dom);
    typeText(label as NonNullable<typeof label>, 'Order');
    expect(plain(h.s().byId[button as string]?.attrs['label'])).toBe('Order');
  });

  it('does not open after other text', async () => {
    const h = renderCanvas([para(P1, 'a')]);
    typeText(startEditing(h, P1, 'text'), ' /');
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.queryByRole('listbox')).toBeNull();
  });
});
