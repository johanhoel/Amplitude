// The link popover's site search (PLAN 12.4): results come 250 ms after the last keystroke. Until the answer for
// the query typed now arrives, it says it is searching; "Nothing found." only follows an answer without hits.
import type { Editor as TiptapEditor } from '@tiptap/react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LINK_SEARCH_DEBOUNCE_MS, LinkPopover, type SearchHit } from '../../../src/editor/rich-text/link-popover';

const ABOUT: SearchHit = { id: 3, type: 'page', title: 'About us', link: '/about/', lang: 'en', translationGroup: 'g-about' };

/** What GET /api/v1/search answers for each query, and the queries it was asked for. */
let answers: Record<string, SearchHit[] | 'fail'>;
const searched: string[] = [];

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

beforeEach(() => {
  vi.useFakeTimers();
  answers = {};
  searched.length = 0;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input), 'http://192.168.1.10');
      const q = url.searchParams.get('q') ?? '';
      searched.push(q);
      const answer = answers[q] ?? [];
      if (answer === 'fail') return json({ error: { code: 'internal', message: 'Down', status: 500, requestId: 'r_test' } }, 500);
      return json(answer);
    }),
  );
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** A TipTap editor with no link at the caret: the popover only reads the link attributes before Apply. */
const tiptap = { getAttributes: () => ({}), isActive: () => false } as unknown as TiptapEditor;

function renderPopover() {
  const anchor = document.createElement('div');
  document.body.append(anchor);
  render(<LinkPopover tiptap={tiptap} anchor={anchor} lang="en" onClose={() => {}} />);
  return screen.getByRole('searchbox', { name: 'Search the site' });
}

async function wait(ms: number): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

describe('link popover search', () => {
  it('says it is searching, not "Nothing found.", while the debounce and the request run', async () => {
    answers['about'] = [ABOUT];
    const search = renderPopover();
    fireEvent.change(search, { target: { value: 'about' } });

    expect(screen.queryByText('Nothing found.')).toBeNull();
    expect(screen.getByText('Searching')).toBeTruthy();
    await wait(LINK_SEARCH_DEBOUNCE_MS - 1);
    expect(searched).toEqual([]);
    expect(screen.queryByText('Nothing found.')).toBeNull();
    expect(screen.getByText('Searching')).toBeTruthy();

    await wait(1);
    expect(searched).toEqual(['about']);
    expect(screen.getByRole('button', { name: /About us/ })).toBeTruthy();
    expect(screen.queryByText('Searching')).toBeNull();
    expect(screen.queryByText('Nothing found.')).toBeNull();
  });

  it('shows "Nothing found." only after an answer without hits, and hides the hits of an older query', async () => {
    answers['about'] = [ABOUT];
    const search = renderPopover();
    fireEvent.change(search, { target: { value: 'about' } });
    await wait(LINK_SEARCH_DEBOUNCE_MS);
    expect(screen.getByRole('button', { name: /About us/ })).toBeTruthy();

    fireEvent.change(search, { target: { value: 'aboutx' } });
    expect(screen.queryByRole('button', { name: /About us/ })).toBeNull();
    expect(screen.queryByText('Nothing found.')).toBeNull();
    expect(screen.getByText('Searching')).toBeTruthy();

    await wait(LINK_SEARCH_DEBOUNCE_MS);
    expect(searched).toEqual(['about', 'aboutx']);
    expect(screen.getByText('Nothing found.')).toBeTruthy();
    expect(screen.queryByText('Searching')).toBeNull();
  });

  it('says the search failed instead of "Nothing found." when the request fails', async () => {
    answers['menu'] = 'fail';
    const search = renderPopover();
    fireEvent.change(search, { target: { value: 'menu' } });
    await wait(LINK_SEARCH_DEBOUNCE_MS);
    expect(screen.getByText('The search did not work. Type the address instead.')).toBeTruthy();
    expect(screen.queryByText('Nothing found.')).toBeNull();
  });

  it('shows nothing for a query shorter than two letters', async () => {
    const search = renderPopover();
    fireEvent.change(search, { target: { value: 'a' } });
    await wait(LINK_SEARCH_DEBOUNCE_MS);
    expect(searched).toEqual([]);
    expect(screen.queryByText('Searching')).toBeNull();
    expect(screen.queryByText('Nothing found.')).toBeNull();
  });
});
