// The canvas under test: small edit modules for the test block definitions (fixtures.ts), shaped like the core
// ones (the paragraph's field is its root <p>, a quote has two fields, an image a caption), and a render helper.
import { act, render } from '@testing-library/react';
import type { Block } from '@folio/shared/schema';
import { Slice } from '@tiptap/pm/model';
import type { Editor as TiptapEditor } from '@tiptap/react';
import type { JSX } from 'react';
import type { BlockEditModule, BlockEditProps } from '../../../src/editor/api';
import { Canvas, type CanvasProps } from '../../../src/editor/canvas/Canvas';
import { liveStore } from '../../../src/editor/rich-text/live';
import { EditorProvider, type CaretTarget, type Editor } from '../../../src/editor/store';
import { makeEditor } from '../store/fixtures';

// jsdom has no layout: ranges get empty rectangles, so ProseMirror's scrollIntoView and coordsAtPos run.
if (typeof Range.prototype.getClientRects !== 'function') {
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
  Range.prototype.getBoundingClientRect = () => new DOMRect(0, 0, 0, 0);
}

/** Edit renders per block id, to check that typing re-renders one block. */
export const renders = new Map<string, number>();

function counted(id: string): void {
  renders.set(id, (renders.get(id) ?? 0) + 1);
}

function module(type: string, Edit: (p: BlockEditProps) => JSX.Element, extra: Partial<BlockEditModule> = {}): BlockEditModule {
  return {
    type,
    Edit: (p) => {
      counted(p.block.id);
      return Edit(p);
    },
    ...extra,
  };
}

export const TEST_MODULES: Record<string, BlockEditModule> = {
  'core/paragraph': module('core/paragraph', ({ shellProps, RichText }) => (
    <RichText attr="text" tag="p" className="fo-paragraph" rootProps={shellProps} />
  )),
  'core/heading': module('core/heading', ({ block, shellProps, RichText }) => (
    <RichText attr="text" tag={`h${String(block.attrs['level'] ?? 2)}`} className="fo-heading" rootProps={shellProps} />
  )),
  'core/list': module('core/list', ({ block, shellProps, RichText }) => {
    const items = block.attrs['items'] as { type?: string } | undefined;
    return <RichText attr="items" tag={items?.type === 'orderedList' ? 'ol' : 'ul'} className="fo-list" rootProps={shellProps} />;
  }),
  'core/quote': module('core/quote', ({ shellProps, RichText }) => (
    <blockquote {...shellProps} className={`fo-quote ${shellProps.className}`}>
      <RichText attr="body" tag="div" />
      <RichText attr="cite" tag="cite" />
    </blockquote>
  )),
  'core/image': module('core/image', ({ shellProps, RichText }) => (
    <figure {...shellProps} className={`fo-image ${shellProps.className}`}>
      <div className="fo-image-frame" />
      <RichText attr="caption" tag="figcaption" />
    </figure>
  )),
  'core/divider': module('core/divider', ({ shellProps }) => <hr {...shellProps} className={`fo-divider ${shellProps.className}`} />),
  'core/group': module('core/group', ({ shellProps, InnerBlocks }) => (
    <div {...shellProps} className={`fo-group ${shellProps.className}`}>
      <InnerBlocks />
    </div>
  )),
  'core/columns': module('core/columns', ({ shellProps, InnerBlocks }) => (
    <div {...shellProps} className={`fo-columns ${shellProps.className}`}>
      <InnerBlocks />
    </div>
  )),
  'core/column': module('core/column', ({ shellProps, InnerBlocks }) => (
    <div {...shellProps} className={`fo-column ${shellProps.className}`}>
      <InnerBlocks />
    </div>
  )),
  'core/buttons': module('core/buttons', ({ shellProps, InnerBlocks }) => (
    <div {...shellProps} className={`fo-buttons ${shellProps.className}`}>
      <InnerBlocks />
    </div>
  )),
  'core/button': module('core/button', ({ shellProps, RichText }) => (
    <div {...shellProps} className={`fo-button ${shellProps.className}`}>
      <RichText attr="label" tag="span" />
    </div>
  )),
};

export interface CanvasHarness extends ReturnType<typeof makeEditor> {
  view: ReturnType<typeof render>;
  /** The root element of a block in the canvas. */
  el(id: string): HTMLElement;
  /** The live TipTap editor, or null. */
  live(): TiptapEditor | null;
}

/** Renders the canvas over `blocks` with the test modules and no content stylesheets. */
export function renderCanvas(blocks: Block[], props: CanvasProps = {}, editorOpts: Parameters<typeof makeEditor>[1] = {}): CanvasHarness {
  renders.clear();
  const m = makeEditor(blocks, { modules: TEST_MODULES, env: { styles: [] }, ...editorOpts });
  const view = render(
    <EditorProvider editor={m.editor}>
      <Canvas {...props} />
    </EditorProvider>,
  );
  return {
    ...m,
    view,
    el: (id) => {
      const found = view.container.querySelector<HTMLElement>(`[data-block-id="${id}"]`);
      if (found === null) throw new Error(`no block ${id} on the canvas`);
      return found;
    },
    live: () => liveStore(m.editor).getState().tiptap,
  };
}

/** Starts typing in a field, as a click or Enter would, and returns its live editor. */
export function startEditing(h: { editor: Editor; live(): TiptapEditor | null }, id: string, attr: string, target: CaretTarget = 'end'): TiptapEditor {
  act(() => {
    h.editor.ui.getState().startTextEditing(id, attr, target);
  });
  const tt = h.live();
  if (tt === null) throw new Error('no live editor');
  return tt;
}

/** A keydown through ProseMirror's handlers (the keymaps of the live editor). */
export function press(tt: TiptapEditor, key: string, mods: { shift?: boolean; mod?: boolean; alt?: boolean; code?: string } = {}): boolean {
  const event = new KeyboardEvent('keydown', {
    key,
    code: mods.code ?? '',
    shiftKey: mods.shift ?? false,
    ctrlKey: mods.mod ?? false,
    altKey: mods.alt ?? false,
    bubbles: true,
    cancelable: true,
  });
  let handled = false;
  act(() => {
    handled = tt.view.someProp('handleKeyDown', (f) => f(tt.view, event)) ?? false;
  });
  return handled;
}

/** A paste through the live editor's handlePaste, with what a clipboard would hold. */
export function paste(tt: TiptapEditor, data: { html?: string; text?: string; images?: number }): boolean {
  const files = Array.from({ length: data.images ?? 0 }, () => ({ type: 'image/png' }));
  const clipboardData = {
    files,
    getData: (type: string) => (type === 'text/html' ? (data.html ?? '') : type === 'text/plain' ? (data.text ?? '') : ''),
  };
  const event = { clipboardData, preventDefault: () => undefined } as unknown as ClipboardEvent;
  let handled = false;
  act(() => {
    handled = tt.view.someProp('handlePaste', (f) => f(tt.view, event, Slice.empty)) ?? false;
  });
  return handled;
}

/** Typing, one character at a time: the handleTextInput props (input rules) first, else the text goes in. */
export function typeText(tt: TiptapEditor, s: string): void {
  for (const ch of s) {
    act(() => {
      const { from, to } = tt.state.selection;
      const insert = () => tt.state.tr.insertText(ch, from, to);
      const handled = tt.view.someProp('handleTextInput', (f) => f(tt.view, from, to, ch, insert)) ?? false;
      if (!handled) tt.view.dispatch(insert());
    });
  }
}
