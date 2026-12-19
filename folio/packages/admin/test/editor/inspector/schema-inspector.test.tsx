// SchemaInspector (PLAN 12.6, 12.8): the fields of a block as a form; each change is one updateAttrs, typing in a
// field is one undo step, and codecs keep numbers numbers.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { CORE_FIELDS, type CoreFieldSet } from '../../../src/editor/inspector/core';
import { SchemaInspector, inspectorIdPrefix } from '../../../src/editor/inspector/SchemaInspector';
import { EditorProvider } from '../../../src/editor/store';
import { bid, heading, makeEditor } from '../store/fixtures';

const H1 = bid('h1');
const K1 = bid('k1');

afterEach(cleanup);

function renderInspector(h: ReturnType<typeof makeEditor>, blockId: string, set: CoreFieldSet | undefined, defaults?: Record<string, unknown>) {
  if (set === undefined) throw new Error('no core fields');
  return render(
    <EditorProvider editor={h.editor}>
      <SchemaInspector blockId={blockId} fields={set.fields} {...(set.codecs ? { codecs: set.codecs } : {})} {...(defaults ? { defaults } : {})} />
    </EditorProvider>,
  );
}

describe('SchemaInspector', () => {
  it('shows a heading level as a select and stores the number', () => {
    const h = makeEditor([heading(H1, 'Title', 2)]);
    renderInspector(h, H1, CORE_FIELDS['core/heading']);
    const select = screen.getByLabelText('Heading level') as HTMLSelectElement;
    expect(select.id).toBe(`${inspectorIdPrefix(H1)}-level`);
    expect(select.value).toBe('2');
    fireEvent.change(select, { target: { value: '3' } });
    expect(h.s().byId[H1]?.attrs['level']).toBe(3);
    expect(h.editor.history.counts.getState().undo).toBe(1);
    act(() => {
      h.editor.undo();
    });
    expect(h.s().byId[H1]?.attrs['level']).toBe(2);
    expect(select.value).toBe('2');
  });

  it('coalesces typing in a text field into one undo step', () => {
    const h = makeEditor([{ id: K1, type: 'core/code', attrs: { code: 'x', language: '', wrap: false } }]);
    renderInspector(h, K1, CORE_FIELDS['core/code']);
    const input = screen.getByLabelText('Language') as HTMLInputElement;
    for (const value of ['p', 'py', 'pyt', 'pyth']) {
      fireEvent.change(input, { target: { value } });
      h.clock.advance(100);
    }
    expect(h.s().byId[K1]?.attrs['language']).toBe('pyth');
    expect(h.editor.history.counts.getState().undo).toBe(1);
  });

  it('shows the type defaults for attributes the block leaves out, without writing them', () => {
    const h = makeEditor([{ id: K1, type: 'core/code', attrs: { code: 'x' } }]);
    renderInspector(h, K1, CORE_FIELDS['core/code'], { language: '', wrap: true });
    const wrap = screen.getByRole('switch', { name: 'Wrap' }) as HTMLInputElement;
    expect(wrap.checked).toBe(true);
    expect(h.s().byId[K1]?.attrs).toEqual({ code: 'x' });
    fireEvent.click(wrap);
    expect(h.s().byId[K1]?.attrs).toEqual({ code: 'x', wrap: false });
  });
});
