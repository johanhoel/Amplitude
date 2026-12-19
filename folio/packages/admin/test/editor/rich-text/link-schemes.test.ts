// Typed tel: and folio: addresses (PLAN 4.6) become links as web addresses do. linkify, which finds them, builds its
// scanner the first time it reads text and ignores schemes registered later, so the field extensions register both
// schemes once when they load. TipTap's own Link registered them a tick after each editor was created (linkify warned
// when text came first) and reset linkify whenever an editor closed. It also registered them with `//` required after
// the colon, which neither scheme has.
import { Editor as TiptapEditor } from '@tiptap/react';
import { afterEach, expect, it, vi } from 'vitest';
import { fieldExtensions } from '../../../src/editor/rich-text/extensions';

const open: TiptapEditor[] = [];

afterEach(() => {
  for (const tt of open.splice(0)) tt.destroy();
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

/** A paragraph field that allows links, mounted as the canvas mounts its live field. */
function field(): TiptapEditor {
  const mount = document.createElement('div');
  document.body.append(mount);
  const tt = new TiptapEditor({
    element: { mount },
    extensions: fieldExtensions({ kind: 'paragraphs', marks: ['link'], placeholder: '' }),
    content: { type: 'doc', content: [{ type: 'paragraph' }] },
    injectCSS: false,
  });
  open.push(tt);
  return tt;
}

/** Types `s` one character at a time, as the keyboard does. */
function type(tt: TiptapEditor, s: string): void {
  for (const ch of s) {
    const { from, to } = tt.state.selection;
    tt.view.dispatch(tt.state.tr.insertText(ch, from, to));
  }
}

function hrefs(tt: TiptapEditor): string[] {
  const found: string[] = [];
  tt.state.doc.descendants((node) => {
    for (const mark of node.marks) if (mark.type.name === 'link') found.push(String(mark.attrs['href']));
  });
  return found;
}

const createEvent = () => new Promise((resolve) => setTimeout(resolve, 0));

it('links tel: and folio: addresses typed at once in a new field, and in the fields opened after it', async () => {
  const warn = vi.spyOn(console, 'warn');

  const first = field();
  type(first, 'Call tel:5550100 today');
  expect(hrefs(first)).toEqual(['tel:5550100']);
  await createEvent();
  type(first, ' or see folio:media/12 now');
  expect(hrefs(first)).toEqual(['tel:5550100', 'folio:media/12']);

  // Closing a field and opening the next one keeps the schemes.
  first.destroy();
  const second = field();
  type(second, 'Directions: folio:media/7 ');
  await createEvent();
  type(second, 'and tel:5550199 ');
  expect(hrefs(second)).toEqual(['folio:media/7', 'tel:5550199']);

  // Two fields open at the same time, the first closed while the second is still in use.
  const third = field();
  await createEvent();
  second.destroy();
  type(third, 'Ask at tel:5550123 ');
  expect(hrefs(third)).toEqual(['tel:5550123']);

  expect(warn.mock.calls.filter(([message]) => String(message).includes('linkifyjs'))).toEqual([]);
});
