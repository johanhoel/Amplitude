import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createMockApi, demoUser, json, renderAdmin, warmUpAdmin, type MockApi } from '../helpers';
import { CATALOG, demoPost, POST_TYPES } from './fixtures';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const COUNTS = { all: 3, mine: 2, published: 1, scheduled: 0, draft: 1, pending: 1, private: 0, trash: 1, 'auto-draft': 0 };

const ROWS = [
  demoPost({ id: 1, title: 'About us', status: 'published' }),
  demoPost({ id: 2, title: '', status: 'draft', authorId: 2, authorName: 'Erik', publishedAt: null, hasPassword: true }),
  demoPost({ id: 3, title: 'Prices', status: 'pending', publishedAt: null }),
];

function contentApi(rows = ROWS): MockApi {
  const api = createMockApi({ user: demoUser('administrator'), catalog: CATALOG });
  api.on('GET /post-types', () => json(200, POST_TYPES));
  api.on('GET /posts', (call) => {
    const status = call.query.get('status');
    const items = status === 'trash' ? [demoPost({ id: 9, title: 'Old news', status: 'trash' })] : rows;
    return json(200, { items, total: items.length, page: 1, perPage: 20, counts: COUNTS });
  });
  return api;
}

beforeAll(() => warmUpAdmin('/pages', contentApi()));

function listCalls(api: MockApi) {
  return api.calls.filter((c) => c.method === 'GET' && c.path === '/posts');
}

describe('content lists', () => {
  it('lists pages with title, author, status and date, status views with counts and Add page', async () => {
    const api = contentApi();
    renderAdmin('/pages', api);
    expect(await screen.findByRole('heading', { level: 1, name: 'Pages' })).toBeTruthy();
    const table = await screen.findByRole('table', { name: 'Pages' });
    await within(table).findByRole('link', { name: 'About us' });

    const add = screen.getByRole('link', { name: 'Add page' });
    expect(add.getAttribute('href')).toBe('/posts/new?type=page');

    const headers = within(table).getAllByRole('columnheader').map((h) => h.textContent);
    expect(headers).toEqual(['Title', 'Author', 'Status', 'Date']);
    expect(within(table).getByRole('link', { name: 'About us' }).getAttribute('href')).toBe('/edit/1');
    expect(within(table).getByText('(no title)')).toBeTruthy();
    expect(within(table).getByText('Password protected')).toBeTruthy();
    expect(within(table).getByText('Erik')).toBeTruthy();
    expect(within(table).getByText('Pending review')).toBeTruthy();
    expect(within(table).getByText(/^Published 3 Dec 2026/)).toBeTruthy();
    expect(within(table).getAllByText(/^Last modified/)).toHaveLength(2);

    const views = screen.getByRole('navigation', { name: 'Views of Pages' });
    const names = within(views).getAllByRole('button').map((b) => b.textContent);
    // Views with nothing in them (Scheduled, Private) are left out.
    expect(names).toEqual(['All (3)', 'Mine (2)', 'Published (1)', 'Drafts (1)', 'Pending (1)', 'Trash (1)']);

    const first = listCalls(api)[0];
    expect(first?.query.get('type')).toBe('page');
    expect(first?.query.get('counts')).toBe('1');
    expect(first?.query.get('status')).toBeNull();
    await waitFor(() => expect(document.title).toBe('Pages ‹ Folio'));
  });

  it('asks the server for a status view, Mine, a search and a sort', async () => {
    const api = contentApi();
    renderAdmin('/posts', api);
    const table = await screen.findByRole('table', { name: 'Posts' });
    await within(table).findByRole('link', { name: 'About us' });
    const views = screen.getByRole('navigation', { name: 'Views of Posts' });

    fireEvent.click(within(views).getByRole('button', { name: 'Drafts (1)' }));
    await waitFor(() => expect(listCalls(api).at(-1)?.query.get('status')).toBe('draft'));
    expect(within(views).getByRole('button', { name: 'Drafts (1)' }).getAttribute('aria-pressed')).toBe('true');

    fireEvent.click(within(views).getByRole('button', { name: 'Mine (2)' }));
    await waitFor(() => expect(listCalls(api).at(-1)?.query.get('author')).toBe('1'));
    expect(listCalls(api).at(-1)?.query.get('status')).toBeNull();

    const search = screen.getByRole('searchbox', { name: 'Search Posts' });
    fireEvent.change(search, { target: { value: 'harbour' } });
    fireEvent.keyDown(search, { key: 'Enter' });
    await waitFor(() => expect(listCalls(api).at(-1)?.query.get('search')).toBe('harbour'));
    await waitFor(() => expect(document.querySelector('[data-live="polite"]')?.textContent).toBe('3 items found'));

    fireEvent.click(screen.getByRole('button', { name: /^Title/ }));
    await waitFor(() => expect(listCalls(api).at(-1)?.query.get('orderBy')).toBe('title'));
    expect(listCalls(api).at(-1)?.query.get('order')).toBe('asc');
    expect(screen.getByRole('columnheader', { name: /Title/ }).getAttribute('aria-sort')).toBe('ascending');
  });

  it('moves a post to the trash, says so in a toast, and Undo restores it', async () => {
    const api = contentApi();
    api.on('DELETE /posts/1', () => new Response(null, { status: 204 }));
    api.on('POST /posts/1/restore', () => json(200, demoPost({ id: 1 })));
    renderAdmin('/pages', api);
    const table = await screen.findByRole('table', { name: 'Pages' });
    const row = (await within(table).findByRole('link', { name: 'About us' })).closest('tr') as HTMLElement;

    const actions = within(row).getByRole('list', { name: 'Actions' });
    expect(within(actions).getAllByRole('link').map((a) => a.textContent)).toEqual(['Edit']);
    expect(within(actions).getAllByRole('button').map((b) => b.textContent)).toEqual(['View', 'Duplicate', 'Trash']);

    fireEvent.click(within(actions).getByRole('button', { name: 'Trash' }));
    const toast = await screen.findByText('About us was moved to the trash.');
    const deleted = api.calls.find((c) => c.method === 'DELETE' && c.path === '/posts/1');
    expect(deleted?.query.get('force')).toBeNull();
    expect(deleted?.headers.get('X-Folio-CSRF')).toBe('csrf-1');

    const undo = within(toast.closest('li') as HTMLElement).getByRole('button', { name: 'Undo' });
    fireEvent.click(undo);
    await screen.findByText('About us was restored.');
    expect(api.calls.some((c) => c.method === 'POST' && c.path === '/posts/1/restore')).toBe(true);
  });

  it('offers Restore and Delete permanently in the trash, and asks before deleting', async () => {
    const api = contentApi();
    api.on('DELETE /posts/9', () => new Response(null, { status: 204 }));
    renderAdmin('/posts?view=trash', api);
    const table = await screen.findByRole('table', { name: 'Posts' });
    const cell = await within(table).findByText('Old news');
    // A post in the trash is not a link to the editor.
    expect(cell.closest('a')).toBeNull();
    const row = cell.closest('tr') as HTMLElement;
    expect(within(row).getAllByRole('button').map((b) => b.textContent)).toEqual(['Restore', 'Delete permanently']);
    expect(within(row).getByText('In the trash')).toBeTruthy();

    fireEvent.click(within(row).getByRole('button', { name: 'Delete permanently' }));
    const dialog = await screen.findByRole('dialog', { name: 'Delete permanently?' });
    expect(within(dialog).getByText('Old news will be deleted for good. This cannot be undone.')).toBeTruthy();
    // Focus starts on Cancel, so Enter does not delete.
    expect(document.activeElement?.textContent).toBe('Cancel');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete permanently' }));
    await screen.findByText('Old news was deleted permanently.');
    const deleted = api.calls.find((c) => c.method === 'DELETE' && c.path === '/posts/9');
    expect(deleted?.query.get('force')).toBe('1');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('opens a preview of a draft through a preview token', async () => {
    const api = contentApi();
    const draft = { ...demoPost({ id: 3, title: 'Prices', status: 'pending' }), excerpt: '', doc: { v: 1, blocks: [] }, layout: 'default', meta: {} };
    api.on('GET /posts/3', () => json(200, draft));
    api.on('POST /posts/3/preview', () => json(200, { url: 'http://localhost/?preview=tok', expiresAt: 1 }));
    const win = { opener: {} as unknown, location: { replace: vi.fn() }, close: vi.fn() };
    const open = vi.fn(() => win);
    vi.stubGlobal('open', open);
    renderAdmin('/pages', api);
    const table = await screen.findByRole('table', { name: 'Pages' });
    const row = (await within(table).findByRole('link', { name: 'Prices' })).closest('tr') as HTMLElement;
    fireEvent.click(within(row).getByRole('button', { name: 'Preview' }));
    await waitFor(() => expect(win.location.replace).toHaveBeenCalledWith('http://localhost/?preview=tok'));
    expect(win.opener).toBeNull();
    expect(api.calls.find((c) => c.path === '/posts/3')?.query.get('context')).toBe('edit');
    const sent = api.calls.find((c) => c.method === 'POST' && c.path === '/posts/3/preview')?.body as Record<string, unknown>;
    expect(Object.keys(sent).sort()).toEqual(['doc', 'excerpt', 'layout', 'meta', 'title']);
  });

  it('hides Add and the edit links from a user who may not edit others’ pages', async () => {
    const api = createMockApi({ user: demoUser('author', { id: 5 }), catalog: CATALOG });
    api.on('GET /post-types', () => json(200, POST_TYPES));
    api.on('GET /posts', () => json(200, { items: [demoPost({ id: 1, authorId: 2, type: 'post', status: 'published' })], total: 1, page: 1, perPage: 20 }));
    renderAdmin('/posts', api);
    const table = await screen.findByRole('table', { name: 'Posts' });
    const cell = await within(table).findByText('About us');
    expect(cell.closest('a')).toBeNull();
    const row = cell.closest('tr') as HTMLElement;
    expect(within(row).getAllByRole('button').map((b) => b.textContent)).toEqual(['View']);
    expect(screen.getByRole('link', { name: 'Add post' }).getAttribute('href')).toBe('/posts/new');
  });

  it('goes back to the last page when the page shown is past it', async () => {
    const api = createMockApi({ user: demoUser('administrator'), catalog: CATALOG });
    api.on('GET /post-types', () => json(200, POST_TYPES));
    const all = Array.from({ length: 20 }, (_, i) => demoPost({ id: i + 1, title: `Post ${i + 1}`, type: 'post' }));
    api.on('GET /posts', (call) => {
      const page = Number(call.query.get('page') ?? '1');
      // Twenty posts: page 2 is empty, as after its only row went to the trash.
      return json(200, { items: page === 1 ? all : [], total: 20, page, perPage: 20, counts: { ...COUNTS, all: 20 } });
    });
    const { router } = renderAdmin('/posts?page=2', api);
    const table = await screen.findByRole('table', { name: 'Posts' });
    await waitFor(() => expect(router.state.location.search).toBe(''));
    expect(await within(table).findByRole('link', { name: 'Post 20' })).toBeTruthy();
    expect(listCalls(api).map((c) => c.query.get('page'))).toEqual(['2', '1']);
  });

  it('marks the page that is the front page', async () => {
    const api = createMockApi({ user: demoUser('administrator'), catalog: CATALOG });
    api.on('GET /post-types', () => json(200, POST_TYPES));
    const rows = [demoPost({ id: 1, title: 'Home', translationGroup: 'g-home' }), demoPost({ id: 2, title: 'About us', translationGroup: 'g-about' })];
    api.on('GET /posts', () => json(200, { items: rows, total: 2, page: 1, perPage: 20, counts: COUNTS, frontPageGroup: 'g-home' }));
    renderAdmin('/pages', api);
    const table = await screen.findByRole('table', { name: 'Pages' });
    const home = (await within(table).findByRole('link', { name: 'Home' })).closest('tr') as HTMLElement;
    const about = within(table).getByRole('link', { name: 'About us' }).closest('tr') as HTMLElement;
    expect(within(home).getByText('Front page')).toBeTruthy();
    expect(within(about).queryByText('Front page')).toBeNull();
  });

  it('says when the post type does not exist', async () => {
    const api = contentApi();
    renderAdmin('/types/recipe', api);
    expect(await screen.findByText(/This post type does not exist/)).toBeTruthy();
    expect(listCalls(api)).toHaveLength(0);
  });
});
