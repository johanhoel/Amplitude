import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState, type ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Combobox, type ComboboxOption } from '../../src/ui/Combobox';
import { AnnouncerProvider, LiveRegion } from '../../src/ui/LiveRegion';
import { PostPicker, TermPicker } from '../../src/ui/Pickers';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

/** A fetch fake: each handler gets the path under /api/v1 and the query. */
function stubFetch(handler: (path: string, query: URLSearchParams) => Response) {
  const calls: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input), 'http://localhost');
      calls.push(`${url.pathname.replace('/api/v1', '')}${url.search}`);
      return handler(url.pathname.replace('/api/v1', ''), url.searchParams);
    }),
  );
  return calls;
}

function Wrap({ children }: { children: ReactNode }) {
  const [client] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: false } } }));
  return (
    <QueryClientProvider client={client}>
      <AnnouncerProvider>
        {children}
        <LiveRegion />
      </AnnouncerProvider>
    </QueryClientProvider>
  );
}

const FRUIT: ComboboxOption[] = [
  { value: 'a', label: 'Apple' },
  { value: 'b', label: 'Banana', description: 'Yellow' },
  { value: 'c', label: 'Cherry' },
];

describe('Combobox', () => {
  it('lists options, moves with the arrow keys through aria-activedescendant and picks with Enter', async () => {
    const onSelect = vi.fn();
    const loadOptions = vi.fn(async (q: string) => FRUIT.filter((f) => f.label.toLowerCase().includes(q.toLowerCase())));
    render(
      <Wrap>
        <Combobox aria-label="Fruit" loadOptions={loadOptions} onSelect={onSelect} delayMs={0} />
      </Wrap>,
    );
    const input = screen.getByRole('combobox', { name: 'Fruit' });
    expect(input.getAttribute('aria-expanded')).toBe('false');
    input.focus();
    fireEvent.change(input, { target: { value: 'an' } });
    const listbox = await screen.findByRole('listbox', { name: 'Suggestions' });
    expect(input.getAttribute('aria-controls')).toBe(listbox.id);
    await screen.findByRole('option', { name: /Banana/ });
    expect(loadOptions).toHaveBeenCalledWith('an', expect.any(AbortSignal));
    expect(input.getAttribute('aria-activedescendant')).toBe(screen.getByRole('option', { name: /Banana/ }).id);
    expect(document.activeElement).toBe(input);
    await waitFor(() => expect(document.querySelector('[aria-live="polite"]')?.textContent).toBe('1 result'));
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onSelect).toHaveBeenCalledWith(FRUIT[1]);
    expect((input as HTMLInputElement).value).toBe('');
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it('opens on ArrowDown with an empty field, says when nothing is found and closes on Escape', async () => {
    render(
      <Wrap>
        <Combobox aria-label="Fruit" loadOptions={async (q) => (q === '' ? FRUIT : [])} onSelect={() => undefined} delayMs={0} />
      </Wrap>,
    );
    const input = screen.getByRole('combobox', { name: 'Fruit' });
    input.focus();
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    await screen.findByRole('option', { name: 'Apple' });
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    expect(input.getAttribute('aria-activedescendant')).toBe(screen.getByRole('option', { name: /Banana/ }).id);
    fireEvent.keyDown(input, { key: 'ArrowUp' });
    expect(input.getAttribute('aria-activedescendant')).toBe(screen.getByRole('option', { name: 'Apple' }).id);
    fireEvent.change(input, { target: { value: 'kiwi' } });
    await screen.findByRole('option', { name: 'Nothing found' });
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(document.activeElement).toBe(input);
    fireEvent.keyDown(input, { key: 'Escape' });
    expect((input as HTMLInputElement).value).toBe('');
  });

  it('reports a failed search assertively', async () => {
    render(
      <Wrap>
        <Combobox aria-label="Fruit" loadOptions={() => Promise.reject(new Error('down'))} onSelect={() => undefined} delayMs={0} />
      </Wrap>,
    );
    fireEvent.change(screen.getByRole('combobox', { name: 'Fruit' }), { target: { value: 'a' } });
    await screen.findByRole('option', { name: 'The search failed. Try again.' });
    await waitFor(() => expect(document.querySelector('[aria-live="assertive"]')?.textContent).toBe('The search failed. Try again.'));
  });
});

const GROUP_A = '0b5f3e8e-1d2c-4c1a-9f3e-6a7b8c9d0e1f';
const GROUP_B = '7c1d2e3f-4a5b-4c6d-8e9f-0a1b2c3d4e5f';

describe('PostPicker', () => {
  it('shows chosen posts by title, searches GET /search and adds a pick', async () => {
    const calls = stubFetch((path, query) => {
      if (path === '/posts') return json({ items: [{ id: 1, title: 'About us', translationGroup: query.get('translationGroup') }], total: 1, page: 1, perPage: 1 });
      if (path === '/search') return json([{ id: 2, type: 'page', title: 'Contact', link: '/contact', lang: 'en', translationGroup: GROUP_B }]);
      return json({}, 404);
    });
    function Demo() {
      const [value, setValue] = useState<string[]>([GROUP_A]);
      return (
        <>
          <PostPicker aria-label="Related pages" multiple value={value} onChange={(v) => setValue(v as string[])} lang="en" postTypes={['page']} />
          <output data-testid="value">{value.join(',')}</output>
        </>
      );
    }
    render(
      <Wrap>
        <Demo />
      </Wrap>,
    );
    expect(await screen.findByText('About us')).toBeTruthy();
    const input = screen.getByRole('combobox', { name: 'Related pages' });
    fireEvent.change(input, { target: { value: 'con' } });
    await screen.findByRole('option', { name: /Contact/ }, { timeout: 2000 });
    expect(calls).toContain('/search?q=con&lang=en&type=page');
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(screen.getByTestId('value').textContent).toBe(`${GROUP_A},${GROUP_B}`);
    expect(screen.getByText('Contact')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Remove About us' }));
    expect(screen.getByTestId('value').textContent).toBe(GROUP_B);
  });
});

describe('TermPicker', () => {
  it('names chosen terms and searches the taxonomy', async () => {
    const calls = stubFetch((path, query) => {
      if (path === '/terms' && query.get('search')) {
        return json({ items: [{ id: 9, taxonomy: 'category', name: 'Garden', slug: 'garden', lang: 'en' }], total: 1, page: 1, perPage: 20 });
      }
      if (path === '/terms') return json({ items: [{ id: 3, taxonomy: 'category', name: 'News', slug: 'news', lang: 'en' }], total: 1, page: 1, perPage: 100 });
      return json({}, 404);
    });
    const onChange = vi.fn();
    render(
      <Wrap>
        <TermPicker aria-label="Categories" taxonomy="category" multiple value={[3]} onChange={onChange} />
      </Wrap>,
    );
    expect(await screen.findByText('News')).toBeTruthy();
    fireEvent.change(screen.getByRole('combobox', { name: 'Categories' }), { target: { value: 'gar' } });
    const option = await screen.findByRole('option', { name: /Garden/ }, { timeout: 2000 });
    act(() => {
      fireEvent.click(option);
    });
    expect(onChange).toHaveBeenCalledWith([3, 9]);
    expect(calls.some((c) => c.startsWith('/terms?taxonomy=category&search=gar'))).toBe(true);
  });
});
