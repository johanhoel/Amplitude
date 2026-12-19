import type { Media } from '@folio/shared/hooks';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, setCsrfToken } from '../../../src/app/api';
import { englishI18n, I18nProvider } from '../../../src/app/i18n';
import { AnnouncerProvider, LiveRegion } from '../../../src/ui/LiveRegion';
import { MediaPicker, type MediaPickerProps } from '../../../src/ui/MediaPicker';
import { uploadMediaFile } from '../../../src/ui/MediaPicker/upload';
import { CATALOG, demoMedia, FakeXhr } from '../../screens/fixtures';

const LIBRARY = [
  demoMedia({ id: 1 }),
  demoMedia({ id: 2, title: 'Pier' }),
  demoMedia({ id: 3, kind: 'video', mime: 'video/mp4', title: 'Waves', sizes: {} }),
];

let calls: URL[] = [];

beforeEach(() => {
  calls = [];
  FakeXhr.reset();
  vi.stubGlobal('XMLHttpRequest', FakeXhr);
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input), 'http://localhost');
      calls.push(url);
      const kinds = url.searchParams.get('kind')?.split(',');
      const items = kinds ? LIBRARY.filter((m) => kinds.includes(m.kind)) : LIBRARY;
      return new Response(JSON.stringify({ items, total: items.length, page: 1, perPage: 30 }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }),
  );
  setCsrfToken('csrf-9');
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  setCsrfToken(null);
});

function Wrap({ children }: { children: ReactNode }) {
  const [client] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: false } } }));
  return (
    <QueryClientProvider client={client}>
      <I18nProvider value={englishI18n(CATALOG)}>
        <AnnouncerProvider>
          {children}
          <LiveRegion />
        </AnnouncerProvider>
      </I18nProvider>
    </QueryClientProvider>
  );
}

function renderPicker(props: Partial<MediaPickerProps> = {}) {
  const onSelect = vi.fn<(media: Media[]) => void>();
  const onClose = vi.fn();
  render(
    <Wrap>
      <button type="button">Choose image</button>
      <MediaPicker open onClose={onClose} onSelect={onSelect} {...props} />
    </Wrap>,
  );
  return { onSelect, onClose };
}

describe('MediaPicker', () => {
  it('chooses one item from the library and hands back the Media shape', async () => {
    const { onSelect } = renderPicker({ title: 'Featured image' });
    const dialog = screen.getByRole('dialog', { name: 'Choose media for Featured image' });
    expect(within(dialog).getByRole('tab', { name: 'Media library' }).getAttribute('aria-selected')).toBe('true');
    const group = await within(dialog).findByRole('group', { name: 'Choose an item' });
    const radios = within(group).getAllByRole('radio') as HTMLInputElement[];
    expect(radios.map((r) => r.labels?.[0]?.textContent ?? '')).toEqual(['Harbour at dawn', 'Pier', 'Waves']);

    const select = within(dialog).getByRole('button', { name: 'Select' }) as HTMLButtonElement;
    expect(select.disabled).toBe(true);
    fireEvent.click(within(group).getByRole('radio', { name: 'Pier' }));
    expect(within(dialog).getByText('1 selected')).toBeTruthy();
    // A second choice replaces the first.
    fireEvent.click(within(group).getByRole('radio', { name: 'Harbour at dawn' }));
    expect((within(group).getByRole('radio', { name: 'Pier' }) as HTMLInputElement).checked).toBe(false);
    fireEvent.click(select);
    expect(onSelect).toHaveBeenCalledTimes(1);
    const picked = onSelect.mock.calls[0]?.[0];
    expect(picked?.map((m) => m.id)).toEqual([1]);
    expect(picked?.[0]).toEqual(LIBRARY[0]);
  });

  it('chooses several items with checkboxes and keeps the order they were chosen in', async () => {
    const { onSelect } = renderPicker({ multiple: true });
    const group = await screen.findByRole('group', { name: 'Choose one or more items' });
    fireEvent.click(within(group).getByRole('checkbox', { name: 'Waves' }));
    fireEvent.click(within(group).getByRole('checkbox', { name: 'Pier' }));
    fireEvent.click(screen.getByRole('button', { name: 'Select 2 items' }));
    expect(onSelect.mock.calls[0]?.[0].map((m) => m.id)).toEqual([3, 2]);
  });

  it('asks the library only for the kinds the caller accepts, and searches', async () => {
    renderPicker({ accept: ['image'] });
    const group = await screen.findByRole('group', { name: 'Choose an item' });
    expect(within(group).getAllByRole('radio')).toHaveLength(2);
    expect(calls[0]?.searchParams.get('kind')).toBe('image');
    // One kind: no type filter to show.
    expect(screen.queryByRole('combobox', { name: 'Filter by type' })).toBeNull();
    const search = screen.getByRole('searchbox', { name: 'Search media' });
    fireEvent.change(search, { target: { value: 'pier' } });
    fireEvent.keyDown(search, { key: 'Enter' });
    await waitFor(() => expect(calls.at(-1)?.searchParams.get('search')).toBe('pier'));
    expect(calls.at(-1)?.searchParams.get('kind')).toBe('image');
  });

  it('uploads in the Upload tab, attaches to the post, and chooses the new item', async () => {
    const { onSelect } = renderPicker({ accept: ['image'], attachTo: 12, initialTab: 'upload' });
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByRole('tab', { name: 'Upload files' }).getAttribute('aria-selected')).toBe('true');
    expect(within(dialog).getByText('Drop a file here to upload it')).toBeTruthy();
    const input = dialog.querySelector('input[type="file"]') as HTMLInputElement;
    expect(input.accept).toBe('image/*');
    expect(input.multiple).toBe(false);

    fireEvent.change(input, { target: { files: [new File(['abc'], 'boat.jpg', { type: 'image/jpeg' })] } });
    const xhr = FakeXhr.last();
    expect(xhr.body?.get('attachTo')).toBe('12');
    expect(xhr.headers['X-Folio-CSRF']).toBe('csrf-9');
    act(() => xhr.progress(1, 4));
    expect((within(dialog).getByRole('progressbar', { name: 'boat.jpg' }) as HTMLProgressElement).value).toBe(0.25);
    act(() => xhr.respond(201, { ...demoMedia({ id: 40, title: 'boat' }), warnings: [{ code: 'duplicate', message: 'This file was uploaded before, as media item 1.', mediaId: 1 }] }));
    await within(dialog).findByText('Uploaded and selected');
    expect(within(dialog).getByText('This file was uploaded before, as media item 1.')).toBeTruthy();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Select' }));
    const picked = onSelect.mock.calls[0]?.[0];
    expect(picked?.map((m) => m.id)).toEqual([40]);
    // The warnings of the upload answer are not part of the Media shape.
    expect(picked?.[0]).not.toHaveProperty('warnings');
  });

  it('does not choose an upload of a kind the caller cannot use', async () => {
    renderPicker({ accept: ['image'], initialTab: 'upload' });
    const dialog = screen.getByRole('dialog');
    const input = dialog.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [new File(['abc'], 'menu.pdf', { type: 'application/pdf' })] } });
    act(() => FakeXhr.last().respond(201, demoMedia({ id: 41, kind: 'document', mime: 'application/pdf', title: 'menu' })));
    await within(dialog).findByText('This type of file cannot be used here.');
    expect((within(dialog).getByRole('button', { name: 'Select' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('cancels an upload on its way', async () => {
    renderPicker({ initialTab: 'upload', multiple: true });
    const dialog = screen.getByRole('dialog');
    const input = dialog.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [new File(['a'], 'one.jpg', { type: 'image/jpeg' }), new File(['b'], 'two.jpg', { type: 'image/jpeg' })] } });
    const first = FakeXhr.last();
    // One file at a time: the second waits.
    expect(FakeXhr.all).toHaveLength(1);
    expect(within(dialog).getByText('Waiting')).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel the upload of one.jpg' }));
    expect(first.aborted).toBe(true);
    await waitFor(() => expect(FakeXhr.all).toHaveLength(2));
    expect(within(dialog).queryByText('one.jpg')).toBeNull();
    expect((FakeXhr.last().body?.get('file') as File).name).toBe('two.jpg');
    await waitFor(() => expect(document.querySelector('[data-live="polite"]')?.textContent).toBe('The upload of one.jpg was canceled.'));
  });

  it('offers no Cancel once the whole file is sent, while the server makes the item', async () => {
    renderPicker({ initialTab: 'upload' });
    const dialog = screen.getByRole('dialog');
    const input = dialog.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [new File(['a'], 'big.jpg', { type: 'image/jpeg' })] } });
    const xhr = FakeXhr.last();
    act(() => xhr.progress(50, 100));
    expect(within(dialog).getByRole('button', { name: 'Cancel the upload of big.jpg' })).toBeTruthy();
    act(() => xhr.progress(100, 100));
    expect(within(dialog).queryByRole('button', { name: 'Cancel the upload of big.jpg' })).toBeNull();
    expect(within(dialog).getByText('Processing on the server')).toBeTruthy();
    expect(xhr.aborted).toBe(false);
    act(() => xhr.respond(201, demoMedia({ id: 42, title: 'big' })));
    expect(await within(dialog).findByText('Uploaded')).toBeTruthy();
  });

  it('closes on Escape and gives focus back to the control that opened it', async () => {
    function Host() {
      const [open, setOpen] = useState(false);
      return (
        <>
          <button type="button" onClick={() => setOpen(true)}>
            Choose image
          </button>
          {open ? <MediaPicker open onClose={() => setOpen(false)} onSelect={() => setOpen(false)} /> : null}
        </>
      );
    }
    render(
      <Wrap>
        <Host />
      </Wrap>,
    );
    const opener = screen.getByRole('button', { name: 'Choose image' });
    opener.focus();
    fireEvent.click(opener);
    const dialog = await screen.findByRole('dialog', { name: 'Choose media' });
    expect(dialog.contains(document.activeElement)).toBe(true);
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(document.activeElement).toBe(opener);
  });
});

describe('uploadMediaFile', () => {
  it('sends the file with the CSRF header and parses a 413 into an ApiError', async () => {
    const result = uploadMediaFile(new File(['x'], 'big.mp4', { type: 'video/mp4' }), { title: 'Big' });
    const xhr = FakeXhr.last();
    expect(xhr.body?.get('title')).toBe('Big');
    expect(xhr.body?.get('attachTo')).toBeNull();
    xhr.respond(413, { error: { code: 'payload_too_large', message: 'The file is larger than 32 MB.', status: 413, requestId: 'r_1' } });
    const error = await result.catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).code).toBe('payload_too_large');
    expect((error as ApiError).message).toBe('The file is larger than 32 MB.');
    expect((error as ApiError).requestId).toBe('r_1');
  });

  it('reports a network failure and an answer that is not JSON', async () => {
    const lost = uploadMediaFile(new File(['x'], 'a.jpg'));
    FakeXhr.last().fail();
    expect(((await lost.catch((e: unknown) => e)) as ApiError).code).toBe('network_error');

    const proxy = uploadMediaFile(new File(['x'], 'b.jpg'));
    const xhr = FakeXhr.last();
    xhr.status = 502;
    xhr.responseText = '<html>Bad gateway</html>';
    xhr.onload?.();
    const error = (await proxy.catch((e: unknown) => e)) as ApiError;
    expect(error.code).toBe('bad_response');
    expect(error.status).toBe(502);
  });

  it('rejects with an AbortError when its signal aborts', async () => {
    const controller = new AbortController();
    const result = uploadMediaFile(new File(['x'], 'a.jpg'), { signal: controller.signal });
    controller.abort();
    const error = await result.catch((e: unknown) => e);
    expect(error).toBeInstanceOf(DOMException);
    expect((error as DOMException).name).toBe('AbortError');
    expect(FakeXhr.last().aborted).toBe(true);
  });
});
