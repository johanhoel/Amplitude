import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ListTable, type ListSort, type ListTableProps, type RowId } from '../../src/ui/ListTable';
import { AnnouncerProvider, LiveRegion } from '../../src/ui/LiveRegion';

afterEach(cleanup);

interface Post {
  id: number;
  title: string;
  author: string;
  status: string;
}

const POSTS: Post[] = [
  { id: 1, title: 'Opening hours', author: 'Demo Editor', status: 'Published' },
  { id: 2, title: 'Summer menu', author: 'Demo Author', status: 'Draft' },
  { id: 3, title: 'Garden party', author: 'Demo Editor', status: 'Scheduled' },
];

function Table(props: Partial<ListTableProps<Post>> & { onBulkCall?: (action: string, ids: RowId[]) => void }) {
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState<ListSort>({ key: 'title', dir: 'asc' });
  const [search, setSearch] = useState('');
  const [view, setView] = useState('all');
  return (
    <AnnouncerProvider>
      <ListTable<Post>
        caption="Posts"
        columns={[
          { key: 'title', label: 'Title', sortable: true, primary: true },
          { key: 'author', label: 'Author' },
          { key: 'status', label: 'Status', sortable: true, render: (row) => <em>{row.status}</em> },
        ]}
        rows={POSTS}
        total={45}
        page={page}
        perPage={20}
        onPage={setPage}
        sort={sort}
        onSort={setSort}
        search={search}
        onSearch={setSearch}
        views={[
          { id: 'all', label: 'All', count: 45 },
          { id: 'draft', label: 'Drafts', count: 3 },
        ]}
        view={view}
        onView={setView}
        bulkActions={[
          { id: 'trash', label: 'Move to trash' },
          { id: 'delete', label: 'Delete permanently', danger: true },
        ]}
        onBulk={props.onBulkCall}
        rowActions={(row) => [
          { id: 'edit', label: 'Edit', href: `/edit/${row.id}` },
          { id: 'trash', label: 'Trash', danger: true, onSelect: () => props.onBulkCall?.('row-trash', [row.id]) },
        ]}
        {...props}
      />
      <LiveRegion />
    </AnnouncerProvider>
  );
}

describe('ListTable', () => {
  it('is a captioned table with column headers, row headers and sort state', () => {
    render(<Table />);
    const table = screen.getByRole('table', { name: 'Posts' });
    const headers = within(table).getAllByRole('columnheader');
    expect(headers.map((h) => h.textContent)).toEqual(['Title', 'Author', 'Status']);
    expect(headers[0]?.getAttribute('aria-sort')).toBe('ascending');
    expect(headers[1]?.hasAttribute('aria-sort')).toBe(false);
    expect(headers[2]?.getAttribute('aria-sort')).toBe('none');
    expect(within(table).getByRole('rowheader', { name: /Opening hours/ })).toBeTruthy();
    expect(within(table).getAllByRole('cell', { name: 'Demo Editor' })).toHaveLength(2);
    expect(table.querySelector('td[data-label="Author"]')).toBeTruthy();
  });

  it('sorts from the header button and announces the new order', async () => {
    render(<Table />);
    fireEvent.click(screen.getByRole('button', { name: 'Title' }));
    expect(screen.getByRole('columnheader', { name: 'Title' }).getAttribute('aria-sort')).toBe('descending');
    await waitFor(() => expect(document.querySelector('[aria-live="polite"]')?.textContent).toBe('Sorted by Title, descending'));
    fireEvent.click(screen.getByRole('button', { name: 'Status' }));
    expect(screen.getByRole('columnheader', { name: 'Status' }).getAttribute('aria-sort')).toBe('ascending');
    expect(screen.getByRole('columnheader', { name: 'Title' }).getAttribute('aria-sort')).toBe('none');
  });

  it('shows views with counts and marks the current one', () => {
    render(<Table />);
    const nav = screen.getByRole('navigation', { name: 'Views of Posts' });
    const all = within(nav).getByRole('button', { name: 'All (45)' });
    expect(all.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(within(nav).getByRole('button', { name: 'Drafts (3)' }));
    expect(within(nav).getByRole('button', { name: 'Drafts (3)' }).getAttribute('aria-pressed')).toBe('true');
  });

  it('labels each row checkbox with the row title and selects all with a mixed state between', async () => {
    render(<Table />);
    const all = screen.getByRole('checkbox', { name: 'Select all rows on this page' }) as HTMLInputElement;
    const first = screen.getByRole('checkbox', { name: 'Select Opening hours' }) as HTMLInputElement;
    fireEvent.click(first);
    expect(first.checked).toBe(true);
    expect(all.indeterminate).toBe(true);
    expect(all.getAttribute('aria-checked')).toBe('mixed');
    expect(screen.getByText('1 selected')).toBeTruthy();
    await waitFor(() => expect(document.querySelector('[aria-live="polite"]')?.textContent).toBe('1 selected'));
    fireEvent.click(all);
    expect(all.checked).toBe(true);
    expect(all.indeterminate).toBe(false);
    expect(screen.getAllByRole('checkbox', { checked: true })).toHaveLength(4);
    fireEvent.click(all);
    expect(screen.queryAllByRole('checkbox', { checked: true })).toHaveLength(0);
  });

  it('runs a bulk action on the selected rows and clears the selection', () => {
    const onBulk = vi.fn();
    render(<Table onBulkCall={onBulk} />);
    const apply = screen.getByRole('button', { name: 'Apply' }) as HTMLButtonElement;
    expect(apply.disabled).toBe(true);
    fireEvent.change(screen.getByRole('combobox', { name: 'Bulk action' }), { target: { value: 'trash' } });
    expect(apply.disabled).toBe(true);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select Summer menu' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select Garden party' }));
    expect(apply.disabled).toBe(false);
    fireEvent.click(apply);
    expect(onBulk).toHaveBeenCalledWith('trash', [2, 3]);
    expect(screen.queryAllByRole('checkbox', { checked: true })).toHaveLength(0);
  });

  it('clears the selection on another page', () => {
    render(<Table />);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select Summer menu' }));
    fireEvent.click(screen.getByRole('button', { name: 'Next page' }));
    expect(screen.getByText('Page 2 of 3')).toBeTruthy();
    expect(screen.queryAllByRole('checkbox', { checked: true })).toHaveLength(0);
  });

  it('puts row actions under the primary cell as links and buttons', () => {
    const onBulk = vi.fn();
    render(<Table onBulkCall={onBulk} />);
    const cell = screen.getByRole('rowheader', { name: /Summer menu/ });
    const actions = within(cell).getByRole('list', { name: 'Actions' });
    expect(within(actions).getByRole('link', { name: 'Edit' }).getAttribute('href')).toBe('/admin/edit/2');
    fireEvent.click(within(actions).getByRole('button', { name: 'Trash' }));
    expect(onBulk).toHaveBeenCalledWith('row-trash', [2]);
  });

  it('searches through the search box', async () => {
    const onSearch = vi.fn();
    render(<Table onSearch={onSearch} />);
    const box = screen.getByRole('searchbox', { name: 'Search Posts' });
    fireEvent.change(box, { target: { value: 'menu' } });
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(onSearch).toHaveBeenCalledWith('menu');
  });

  it('shows the empty text, and a spinner while loading', () => {
    const { rerender } = render(<Table rows={[]} total={0} emptyText="No posts match." />);
    expect(screen.getByRole('cell', { name: 'No posts match.' })).toBeTruthy();
    rerender(<Table rows={[]} total={0} loading />);
    expect(screen.getByRole('img', { name: 'Loading' })).toBeTruthy();
    expect(screen.getByRole('table').closest('[aria-busy]')?.getAttribute('aria-busy')).toBe('true');
  });

  it('leaves out checkboxes, bulk menu, views and search when they are not given', () => {
    render(
      <ListTable<Post>
        caption="Authors"
        columns={[{ key: 'author', label: 'Author' }]}
        rows={POSTS}
        total={3}
        page={1}
        perPage={20}
        onPage={() => undefined}
      />,
    );
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(screen.queryByRole('search')).toBeNull();
    expect(screen.queryByRole('navigation', { name: /Views/ })).toBeNull();
    expect(screen.getAllByRole('rowheader')).toHaveLength(3);
    expect(screen.getByText('3 items')).toBeTruthy();
  });
});
