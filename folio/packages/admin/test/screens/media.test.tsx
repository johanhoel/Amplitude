import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { apiError, createMockApi, demoUser, json, renderAdmin, warmUpAdmin, type MockApi } from '../helpers';
import { CATALOG, demoMedia, FakeXhr } from './fixtures';

beforeEach(() => {
  FakeXhr.reset();
  vi.stubGlobal('XMLHttpRequest', FakeXhr);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const ITEMS = [
  demoMedia({ id: 1 }),
  demoMedia({ id: 2, title: 'Pier', alt: '', originalName: 'pier.jpg' }),
  demoMedia({ id: 3, kind: 'document', mime: 'application/pdf', title: '', originalName: 'menu.pdf', width: null, height: null, sizes: {} }),
];

function mediaApi(): MockApi {
  const api = createMockApi({ user: demoUser('administrator'), catalog: CATALOG });
  api.on('GET /media', () => json(200, { items: ITEMS, total: ITEMS.length, page: 1, perPage: 40 }));
  return api;
}

beforeAll(() => warmUpAdmin('/media', mediaApi()));

function libraryCalls(api: MockApi) {
  return api.calls.filter((c) => c.method === 'GET' && c.path === '/media');
}

describe('media library', () => {
  it('shows a grid of items with names, marks images without alt text, and filters by type and search', async () => {
    const api = mediaApi();
    renderAdmin('/media', api);
    expect(await screen.findByRole('heading', { level: 1, name: 'Media library' })).toBeTruthy();
    const grid = await screen.findByRole('region', { name: 'Media items' });
    const buttons = within(grid).getAllByRole('button');
    expect(buttons.map((b) => b.textContent)).toEqual(['Harbour at dawn', 'PierNo alt text', 'menu.pdf']);
    expect(screen.getByRole('button', { name: 'Grid' }).getAttribute('aria-pressed')).toBe('true');
    expect(libraryCalls(api)[0]?.query.get('perPage')).toBe('40');

    fireEvent.change(screen.getByRole('combobox', { name: 'Filter by type' }), { target: { value: 'document' } });
    await waitFor(() => expect(libraryCalls(api).at(-1)?.query.get('kind')).toBe('document'));

    const search = screen.getByRole('searchbox', { name: 'Search media' });
    fireEvent.change(search, { target: { value: 'pier' } });
    fireEvent.keyDown(search, { key: 'Enter' });
    await waitFor(() => expect(libraryCalls(api).at(-1)?.query.get('search')).toBe('pier'));
  });

  it('switches to the list view with file, type, size and date columns', async () => {
    const api = mediaApi();
    renderAdmin('/media', api);
    await screen.findByRole('region', { name: 'Media items' });
    fireEvent.click(screen.getByRole('button', { name: 'List' }));
    const table = await screen.findByRole('table', { name: 'Media library' });
    expect(within(table).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['File', 'Type', 'Size', 'Uploaded']);
    expect(within(table).getByText('PDF')).toBeTruthy();
    expect(within(table).getAllByText('240 kB')).toHaveLength(3);
    const row = within(table).getByRole('button', { name: 'Pier' }).closest('tr') as HTMLElement;
    expect(within(within(row).getByRole('list', { name: 'Actions' })).getAllByRole('button').map((b) => b.textContent)).toEqual([
      'Edit details',
      'View file',
      'Move to trash',
    ]);
  });

  it('opens the details dialog with usage, saves only the changed fields, and gives focus back', async () => {
    const api = mediaApi();
    const full = { ...demoMedia({ id: 2, title: 'Pier', alt: '', originalName: 'pier.jpg' }), usage: [{ postId: 4, title: 'About us' }, { postId: 6, title: '' }] };
    api.on('GET /media/2', () => json(200, full));
    api.on('PATCH /media/2', (call) => json(200, { ...full, ...(call.body as object) }));
    renderAdmin('/media', api);
    const grid = await screen.findByRole('region', { name: 'Media items' });
    const opener = within(grid).getByRole('button', { name: /Pier/ });
    opener.focus();
    fireEvent.click(opener);

    const dialog = await screen.findByRole('dialog', { name: 'Details of Pier' });
    await within(dialog).findByText('Used in 2 posts');
    expect(within(dialog).getByRole('link', { name: 'About us' }).getAttribute('href')).toBe('/edit/4');
    expect(within(dialog).getByRole('link', { name: 'Post 6 (no title)' })).toBeTruthy();
    // Numbers in messages are formatted in the admin language.
    expect(within(dialog).getByText('1,600 x 1,067 pixels')).toBeTruthy();
    expect(within(dialog).getByText('This image has no alt text')).toBeTruthy();
    const url = within(dialog).getByRole('textbox', { name: 'File URL' }) as HTMLInputElement;
    expect(url.value).toBe('http://localhost:3000/uploads/2026/12/harbour-2.jpg');

    const save = within(dialog).getByRole('button', { name: 'Save' }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add alt text' }));
    const alt = within(dialog).getByRole('textbox', { name: 'Alt text' });
    expect(document.activeElement).toBe(alt);
    fireEvent.change(alt, { target: { value: 'A wooden pier in fog' } });
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Caption' }), { target: { value: 'Morning' } });
    expect(save.disabled).toBe(false);
    fireEvent.click(save);
    await screen.findByText('Media details saved.');
    const patch = api.calls.find((c) => c.method === 'PATCH' && c.path === '/media/2');
    expect(patch?.body).toEqual({ alt: 'A wooden pier in fog', caption: 'Morning' });
    await waitFor(() => expect(within(dialog).queryByText('This image has no alt text')).toBeNull());

    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(document.activeElement).toBe(within(screen.getByRole('region', { name: 'Media items' })).getByRole('button', { name: /Pier/ }));
  });

  it('shows the server’s field errors from a 422 next to the field', async () => {
    const api = mediaApi();
    api.on('GET /media/1', () => json(200, { ...demoMedia({ id: 1 }), usage: [] }));
    api.on('PATCH /media/1', () =>
      json(422, { error: { code: 'validation_failed', message: 'Check the fields.', status: 422, details: [{ path: 'title', message: 'Too long' }] } }),
    );
    renderAdmin('/media?item=1', api);
    const dialog = await screen.findByRole('dialog', { name: 'Details of Harbour at dawn' });
    const title = await within(dialog).findByRole('textbox', { name: 'Title' });
    fireEvent.change(title, { target: { value: 'New name' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await within(dialog).findByText('Too long');
    // The summary at the top takes focus and links to the field (13.11).
    const summaryLink = within(dialog).getByRole('link', { name: 'Title: Too long' });
    await waitFor(() => expect(summaryLink.closest('[tabindex="-1"]')).toBe(document.activeElement));
    fireEvent.click(summaryLink);
    expect(document.activeElement).toBe(title);
    expect(title.getAttribute('aria-invalid')).toBe('true');
    expect(title.getAttribute('aria-describedby')).toContain(within(dialog).getByText('Too long').id);
  });

  it('asks before moving to the trash, and again with the usage when the file is in use', async () => {
    const api = mediaApi();
    api.on('GET /media/1', () => json(200, { ...demoMedia({ id: 1 }), usage: [{ postId: 4, title: 'About us' }] }));
    api.on('DELETE /media/1', (call) =>
      call.query.get('force') === '1'
        ? new Response(null, { status: 204 })
        : json(409, { error: { code: 'in_use', message: 'This item is in use.', status: 409, details: [{ path: 'usage[0]', message: 'Used in About us.' }] } }),
    );
    renderAdmin('/media?item=1', api);
    const dialog = await screen.findByRole('dialog', { name: 'Details of Harbour at dawn' });
    fireEvent.click(await within(dialog).findByRole('button', { name: 'Move to trash' }));

    const confirm = await screen.findByRole('dialog', { name: 'Move to the trash?' });
    fireEvent.click(within(confirm).getByRole('button', { name: 'Move to trash' }));
    const inUse = await screen.findByRole('dialog', { name: 'This file is in use' });
    expect(within(inUse).getByText('Harbour at dawn is used in 1 post, which will show a missing file.')).toBeTruthy();
    expect(within(inUse).getByText('Used in About us.')).toBeTruthy();
    fireEvent.click(within(inUse).getByRole('button', { name: 'Move to trash anyway' }));

    await screen.findByText('Harbour at dawn was moved to the trash.');
    const deletes = api.calls.filter((c) => c.method === 'DELETE' && c.path === '/media/1');
    expect(deletes.map((c) => c.query.get('force'))).toEqual([null, '1']);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    // The list reloads, but the trashed item is not asked for again (the server would answer 404).
    const gone = api.calls.indexOf(deletes[1] as (typeof api.calls)[number]);
    await waitFor(() => expect(api.calls.slice(gone).some((c) => c.method === 'GET' && c.path === '/media')).toBe(true));
    expect(api.calls.slice(gone).filter((c) => c.method === 'GET' && c.path === '/media/1')).toEqual([]);
  });

  it('uploads with the button, shows progress, and lists the result', async () => {
    const api = mediaApi();
    renderAdmin('/media', api);
    await screen.findByRole('region', { name: 'Media items' });
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    expect(input.tabIndex).toBe(-1);
    const file = new File(['x'.repeat(2048)], 'lake.jpg', { type: 'image/jpeg' });
    const before = libraryCalls(api).length;
    fireEvent.change(input, { target: { files: [file] } });

    const uploads = await screen.findByRole('region', { name: 'Uploads' });
    const xhr = FakeXhr.last();
    expect(xhr.method).toBe('POST');
    expect(xhr.url).toBe('/api/v1/media');
    expect(xhr.headers['X-Folio-CSRF']).toBe('csrf-1');
    expect((xhr.body?.get('file') as File).name).toBe('lake.jpg');

    act(() => xhr.progress(1024, 2048));
    const bar = within(uploads).getByRole('progressbar', { name: 'lake.jpg' }) as HTMLProgressElement;
    expect(bar.value).toBe(0.5);
    expect(within(uploads).getByText('Uploading, 50%')).toBeTruthy();

    act(() => xhr.respond(201, demoMedia({ id: 7, title: 'lake', originalName: 'lake.jpg' })));
    await within(uploads).findByText('Uploaded');
    expect(within(uploads).queryByRole('progressbar')).toBeNull();
    await waitFor(() => expect(document.querySelector('[data-live="polite"]')?.textContent).toBe('lake.jpg uploaded.'));
    await waitFor(() => expect(libraryCalls(api).length).toBeGreaterThan(before));
    expect(within(uploads).getByRole('button', { name: 'Edit the details of lake.jpg' })).toBeTruthy();
  });

  it('uploads files dropped anywhere on the screen and shows the server’s reason when one fails', async () => {
    const api = mediaApi();
    renderAdmin('/media', api);
    await screen.findByRole('region', { name: 'Media items' });
    const file = new File(['<svg/>'], 'logo.svg', { type: 'image/svg+xml' });
    const dataTransfer = { types: ['Files'], files: [file], dropEffect: 'none' };
    fireEvent.dragEnter(window, { dataTransfer });
    expect(await screen.findByText('Drop the files to upload them')).toBeTruthy();
    fireEvent.drop(window, { dataTransfer });
    await waitFor(() => expect(screen.queryByText('Drop the files to upload them')).toBeNull());

    const xhr = FakeXhr.last();
    act(() => xhr.respond(415, { error: { code: 'unsupported_media_type', message: 'SVG files can carry scripts, so they cannot be uploaded.', status: 415 } }));
    const uploads = await screen.findByRole('region', { name: 'Uploads' });
    await within(uploads).findByText('Upload failed: SVG files can carry scripts, so they cannot be uploaded.');
    await waitFor(() =>
      expect(document.querySelector('[data-live="assertive"]')?.textContent).toBe(
        'logo.svg could not be uploaded: SVG files can carry scripts, so they cannot be uploaded.',
      ),
    );
    fireEvent.click(within(uploads).getByRole('button', { name: 'Remove logo.svg from this list' }));
    expect(screen.queryByRole('region', { name: 'Uploads' })).toBeNull();
  });

  it('goes back to the last page when the page shown is past it, instead of calling the library empty', async () => {
    const api = createMockApi({ user: demoUser('administrator'), catalog: CATALOG });
    const all = Array.from({ length: 40 }, (_, i) => demoMedia({ id: i + 1, title: `Photo ${i + 1}` }));
    api.on('GET /media', (call) => {
      const page = Number(call.query.get('page') ?? '1');
      return json(200, { items: page === 1 ? all : [], total: 40, page, perPage: 40 });
    });
    const { router } = renderAdmin('/media?page=2', api);
    expect(await screen.findByRole('heading', { level: 1, name: 'Media library' })).toBeTruthy();
    await waitFor(() => expect(router.state.location.search).toBe(''));
    const grid = await screen.findByRole('region', { name: 'Media items' });
    expect(within(grid).getByRole('button', { name: /Photo 40/ })).toBeTruthy();
    expect(screen.queryByText('The media library is empty')).toBeNull();
    expect(libraryCalls(api).map((c) => c.query.get('page'))).toEqual(['2', '1']);
  });

  it('shows the empty library with an upload button', async () => {
    const api = createMockApi({ user: demoUser('administrator'), catalog: CATALOG });
    api.on('GET /media', () => json(200, { items: [], total: 0, page: 1, perPage: 40 }));
    renderAdmin('/media', api);
    expect(await screen.findByRole('heading', { level: 2, name: 'The media library is empty' })).toBeTruthy();
    expect(screen.getAllByRole('button', { name: 'Select files' }).length).toBe(1);
  });

  it('shows an error with Try again when the library cannot load', async () => {
    const api = createMockApi({ user: demoUser('administrator'), catalog: CATALOG });
    api.on('GET /media', () => apiError(403, 'forbidden', 'You are not allowed to do that.'));
    renderAdmin('/media', api);
    expect(await screen.findByText('You are not allowed to do that.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
  });
});
