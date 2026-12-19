// Text blocks (PLAN 4.5, 12.4, 12.6): the list and heading toolbars, the code and HTML text areas (Tab inserts
// spaces, Escape gives focus back, the block keys stay out of the way), and the table's row and column edits.
import { cleanup, fireEvent, screen, waitFor, within, act } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { tableOps, TABLE_MAX_COLUMNS, TABLE_MAX_ROWS, cellOf } from '../../src/blocks/table';
import { block, renderBlocks, text } from './fixtures';

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  fetchMock.mockReset();
  fetchMock.mockImplementation(async () => new Response('', { status: 204 }));
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function toolbar(blockId: string): HTMLElement {
  return screen.getByTestId(`toolbar-${blockId}`);
}

describe('core/list', () => {
  it('switches between bullets and numbers from the toolbar', () => {
    const list = block('core/list', { items: { type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'paragraph', content: text('One') }] }] } });
    const h = renderBlocks([list]);
    expect(h.el(list.id).tagName).toBe('UL');
    const numbered = within(toolbar(list.id)).getByRole('button', { name: 'Numbered list' });
    expect(numbered.getAttribute('aria-pressed')).toBe('false');
    act(() => {
      fireEvent.click(numbered);
    });
    expect(h.el(list.id).tagName).toBe('OL');
    expect(within(toolbar(list.id)).getByRole('button', { name: 'Numbered list' }).getAttribute('aria-pressed')).toBe('true');
    expect(h.el(list.id).textContent).toBe('One');
  });
});

describe('core/heading', () => {
  it('changes the level from the toolbar menu', () => {
    const heading = block('core/heading', { text: text('Router setup'), level: 2 });
    const h = renderBlocks([heading]);
    expect(h.el(heading.id).tagName).toBe('H2');
    act(() => {
      fireEvent.click(within(toolbar(heading.id)).getByRole('button', { name: 'Heading level: 2' }));
    });
    act(() => {
      fireEvent.click(screen.getByRole('menuitemcheckbox', { name: 'Heading 4' }));
    });
    expect(h.el(heading.id).tagName).toBe('H4');
    expect(h.el(heading.id).textContent).toBe('Router setup');
  });
});

describe('core/code', () => {
  it('types into a labeled text area; Tab inserts two spaces and Escape returns to the block', () => {
    const code = block('core/code', { code: 'ping', language: 'bash' });
    const h = renderBlocks([code]);
    const root = h.el(code.id);
    expect(root.querySelector('code')?.className).toBe('language-bash');
    const area = within(root).getByRole('textbox', { name: 'Code' });
    expect(area.getAttribute('aria-describedby')).toBeTruthy();

    fireEvent.change(area, { target: { value: 'ping 192.168.1.1' } });
    expect(h.editor.doc.getState().byId[code.id]?.attrs['code']).toBe('ping 192.168.1.1');

    (area as HTMLTextAreaElement).setSelectionRange(0, 0);
    fireEvent.keyDown(area, { key: 'Tab' });
    expect(h.editor.doc.getState().byId[code.id]?.attrs['code']).toBe('  ping 192.168.1.1');

    // Backspace and Enter are text keys here, not block keys.
    fireEvent.keyDown(area, { key: 'Backspace' });
    fireEvent.keyDown(area, { key: 'Enter' });
    expect(h.editor.doc.getState().children['root']).toEqual([code.id]);

    area.focus();
    fireEvent.keyDown(area, { key: 'Escape' });
    expect(document.activeElement).toBe(root);
  });
});

describe('core/html', () => {
  it('previews the sanitized markup for users without unfiltered_html, and says scripts are removed', async () => {
    fetchMock.mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith('/api/v1/sanitize')) return new Response(JSON.stringify({ html: '<p>Clean</p>' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      return new Response('', { status: 204 });
    });
    const htmlBlock = block('core/html', { html: '<p>Clean</p><script>alert(1)</script>' });
    const h = renderBlocks([htmlBlock], { can: (cap) => cap !== 'unfiltered_html' });
    const root = h.el(htmlBlock.id);
    expect(within(root).getByText('Scripts and styles are removed when you save.')).toBeTruthy();
    const preview = within(root).getByRole('button', { name: 'Preview' });
    act(() => {
      fireEvent.click(preview);
    });
    expect(preview.getAttribute('aria-pressed')).toBe('true');
    const frame = await waitFor(() => {
      const f = root.querySelector('iframe');
      if (f === null) throw new Error('no frame yet');
      return f;
    });
    expect(frame.getAttribute('sandbox')).toBe('allow-same-origin');
    expect(frame.getAttribute('srcdoc')).toContain('<p>Clean</p>');
    expect(frame.getAttribute('srcdoc')).not.toContain('<script>');
    const call = fetchMock.mock.calls.find(([input]) => String(input).endsWith('/api/v1/sanitize'));
    expect(call).toBeDefined();
  });

  it('shows the markup as written for users with unfiltered_html, without asking the server', () => {
    const htmlBlock = block('core/html', { html: '<p>Raw</p>' });
    const h = renderBlocks([htmlBlock], { can: () => true });
    const root = h.el(htmlBlock.id);
    act(() => {
      fireEvent.click(within(root).getByRole('button', { name: 'Preview' }));
    });
    expect(root.querySelector('iframe')?.getAttribute('srcdoc')).toContain('<p>Raw</p>');
    expect(fetchMock.mock.calls.some(([input]) => String(input).includes('/sanitize'))).toBe(false);
  });
});

describe('core/table', () => {
  const rows = () => [
    [text('Port'), text('Use')],
    [text('22'), text('SSH')],
  ];

  it('edits rows and columns as pure functions within the limits', () => {
    const a = { rows: rows(), colAlign: ['start' as const, 'end' as const] };
    expect(tableOps.insertRow(a, 1)?.rows).toHaveLength(3);
    expect(tableOps.insertRow(a, 1)?.rows?.[1]).toEqual([[], []]);
    expect(tableOps.removeRow({ rows: [rows()[0] ?? []] }, 0)).toBeNull();
    const wider = tableOps.insertColumn(a, 1);
    expect(wider?.rows?.[0]).toEqual([text('Port'), [], text('Use')]);
    expect(wider?.colAlign).toEqual(['start', 'start', 'end']);
    expect(tableOps.removeColumn(a, 0)).toEqual({ rows: [[text('Use')], [text('SSH')]], colAlign: ['end'] });
    expect(tableOps.alignColumn(a, 1, 'start')).toEqual({ colAlign: [] });
    expect(tableOps.alignColumn(a, 0, 'center')).toEqual({ colAlign: ['center', 'end'] });
    const full = { rows: Array.from({ length: TABLE_MAX_ROWS }, () => [[]]), colAlign: [] };
    expect(tableOps.insertRow(full, 0)).toBeNull();
    const wide = { rows: [Array.from({ length: TABLE_MAX_COLUMNS }, () => [])], colAlign: [] };
    expect(tableOps.insertColumn(wide, 0)).toBeNull();
    expect(cellOf('rows.3.1')).toEqual({ row: 3, col: 1 });
    expect(cellOf('caption')).toBeNull();
  });

  it('renders head and body cells as fields and adds a row from the toolbar', () => {
    const table = block('core/table', { rows: rows(), headRow: true, colAlign: ['start', 'end'] });
    const h = renderBlocks([table]);
    const root = h.el(table.id);
    expect(root.querySelectorAll('thead th')).toHaveLength(2);
    expect(root.querySelectorAll('tbody td')).toHaveLength(2);
    expect(root.querySelector('tbody td:nth-child(2)')?.classList.contains('fo-ta-end')).toBe(true);
    // No caption element while the caption is empty and the block is not selected.
    expect(root.querySelector('caption')).toBeNull();

    act(() => {
      fireEvent.click(within(toolbar(table.id)).getByRole('button', { name: 'Table: row 2, column 2' }));
    });
    act(() => {
      fireEvent.click(screen.getByRole('menuitem', { name: 'Insert row below' }));
    });
    expect(h.editor.doc.getState().byId[table.id]?.attrs['rows']).toHaveLength(3);
    expect(root.querySelectorAll('tbody tr')).toHaveLength(2);
  });
});
