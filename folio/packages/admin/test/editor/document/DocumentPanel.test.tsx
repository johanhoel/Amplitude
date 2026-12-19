// The document panel (PLAN 12.9) rendered: summary fields that write to the store, visibility with a password,
// the slug check, the excerpt and discussion panels, the slots for terms and plugin panels, and the title field.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '../../../src/app/i18n';
import { DocumentPanel } from '../../../src/editor/document/DocumentPanel';
import { setDocumentInfo } from '../../../src/editor/document/info';
import { TitleField } from '../../../src/editor/document/TitleField';
import { EditorProvider } from '../../../src/editor/store';
import { PublishPanel } from '../../../src/editor/toolbar/PublishPanel';
import { saveStore } from '../../../src/editor/toolbar/save';
import { editorI18n } from '../dnd/catalogs';
import { bid, doc, makeEditor, para } from '../store/fixtures';

const P1 = bid('p1');

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (input) => {
    const url = String(input);
    if (url.includes('/slugs/check')) {
      const slug = new URL(url, 'http://folio.invalid').searchParams.get('slug') ?? '';
      const taken = slug === 'taken';
      return new Response(JSON.stringify({ available: !taken, suggestion: taken ? 'taken-2' : slug }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    return new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } });
  });
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function setup(node: ReactNode, fields: Record<string, unknown> = {}) {
  const h = makeEditor([]);
  h.editor.load({
    doc: doc(para(P1, 'Body')),
    postId: 7,
    postType: 'page',
    lang: 'en',
    version: 3,
    fields: { title: 'About', slug: 'about', status: 'draft', authorId: 1, ...fields },
  });
  setDocumentInfo(h.editor, {
    link: '/about/',
    savedSlug: 'about',
    authorName: 'Editor',
    layouts: [
      { key: 'default', label: 'Default' },
      { key: 'landing', label: 'Landing page', postTypes: ['page'] },
    ],
  });
  saveStore(h.editor).setState({ serverStatus: 'draft' });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = render(
    <MemoryRouter>
      <QueryClientProvider client={client}>
        <I18nProvider value={editorI18n()}>
          <EditorProvider editor={h.editor}>{node}</EditorProvider>
        </I18nProvider>
      </QueryClientProvider>
    </MemoryRouter>,
  );
  return { ...h, view };
}

describe('DocumentPanel', () => {
  it('shows the summary, excerpt and discussion panels and the two slots', () => {
    setup(<DocumentPanel termsPanel={<p>Terms slot</p>} pluginPanels={<p>Plugin slot</p>} />);
    expect(screen.getByRole('textbox', { name: 'URL slug' })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Excerpt/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Discussion/ })).toBeTruthy();
    expect(screen.getByText('Terms slot')).toBeTruthy();
    expect(screen.getByText('Plugin slot')).toBeTruthy();
  });

  it('makes the post private, and asks for a password when it is protected', () => {
    const h = setup(<DocumentPanel />);
    fireEvent.click(screen.getByRole('radio', { name: /^Private/ }));
    expect(h.s().fields.status).toBe('private');
    fireEvent.click(screen.getByRole('radio', { name: 'Password protected' }));
    expect(h.s().fields.status).toBe('draft');
    const password = screen.getByLabelText('Password');
    fireEvent.change(password, { target: { value: 'open sesame' } });
    expect(h.s().fields.password).toBe('open sesame');
  });

  it('says the author can be changed later while the server lists no users, and asks it for none', () => {
    setup(<DocumentPanel />);
    expect(screen.queryByRole('button', { name: 'Change author' })).toBeNull();
    expect(screen.getByText('Choosing another author comes with the Users screen in a later update.')).toBeTruthy();
    expect(fetchMock.mock.calls.some(([input]) => String(input).includes('/users'))).toBe(false);
  });

  it('offers Change author once the editor context says the server lists users', () => {
    const h = setup(<DocumentPanel />);
    act(() => h.editor.env.setState({ context: { features: { users: true } } }));
    expect(screen.queryByText(/comes with the Users screen/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Change author' }));
    expect(screen.getByText('New author')).toBeTruthy();
  });

  it('chooses a layout of the theme', () => {
    const h = setup(<DocumentPanel />);
    fireEvent.change(screen.getByRole('combobox', { name: 'Layout' }), { target: { value: 'landing' } });
    expect(h.s().fields.layout).toBe('landing');
  });

  it('checks the slug and offers the suggestion when it is taken', async () => {
    vi.useFakeTimers();
    const h = setup(<DocumentPanel />);
    fireEvent.change(screen.getByRole('textbox', { name: 'URL slug' }), { target: { value: 'taken' } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(600);
    });
    const use = screen.getByRole('button', { name: 'Use taken-2' });
    fireEvent.click(use);
    expect(h.s().fields.slug).toBe('taken-2');
  });

  it('writes the excerpt and the discussion setting', () => {
    const h = setup(<DocumentPanel />, { commentStatus: 'closed' });
    fireEvent.click(screen.getByRole('button', { name: /Excerpt/ }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Excerpt' }), { target: { value: 'In short' } });
    expect(h.s().fields.excerpt).toBe('In short');
    fireEvent.click(screen.getByRole('button', { name: /Discussion/ }));
    fireEvent.click(screen.getByRole('switch', { name: 'Allow comments' }));
    expect(h.s().fields.commentStatus).toBe('open');
  });

  it('picks a parent page of the same language, never the page itself or one below it, and sets the order', async () => {
    // Pages 7 (this one) > 9 > 11; 3 is the current parent; 4 is free.
    const children: Record<string, { id: number; title: string }[]> = { '7': [{ id: 9, title: 'Team' }], '9': [{ id: 11, title: 'Anna' }] };
    const pages = [
      { id: 11, title: 'Anna' },
      { id: 7, title: 'About' },
      { id: 4, title: 'Contact' },
      { id: 3, title: 'Home' },
      { id: 9, title: 'Team' },
    ];
    fetchMock.mockImplementation(async (input) => {
      const url = new URL(String(input), 'http://folio.invalid');
      const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
      if (url.pathname.endsWith('/posts/3')) return json({ id: 3, title: 'Home' });
      if (url.pathname.endsWith('/posts')) {
        expect(url.searchParams.get('type')).toBe('page');
        expect(url.searchParams.get('lang')).toBe('en');
        const parent = url.searchParams.get('parent');
        const items = parent === null ? pages : (children[parent] ?? []);
        return json({ items, total: items.length, page: 1, perPage: 100 });
      }
      return json({});
    });
    const h = setup(<DocumentPanel />, { parentId: 3, menuOrder: 2 });
    expect(await screen.findByText('Home')).toBeTruthy();

    const search = screen.getByRole('combobox', { name: 'Parent page' });
    fireEvent.keyDown(search, { key: 'ArrowDown' });
    const contact = await screen.findByRole('option', { name: 'Contact' });
    const listbox = screen.getByRole('listbox');
    expect(within(listbox).getAllByRole('option').map((o) => o.textContent)).toEqual(['Contact']);
    fireEvent.click(contact);
    expect(h.s().fields.parentId).toBe(4);
    fireEvent.click(screen.getByRole('button', { name: 'Remove the parent Contact' }));
    expect(h.s().fields.parentId).toBeNull();

    const order = screen.getByRole('textbox', { name: 'Order' });
    fireEvent.change(order, { target: { value: '-' } });
    expect(order).toHaveProperty('value', '-');
    expect(h.s().fields.menuOrder).toBe(2);
    fireEvent.change(order, { target: { value: '-5' } });
    expect(h.s().fields.menuOrder).toBe(-5);
    fireEvent.change(order, { target: { value: '' } });
    fireEvent.blur(order);
    expect(h.s().fields.menuOrder).toBe(0);
  });

  it('has no parent or order for posts', () => {
    const h = makeEditor([]);
    h.editor.load({ doc: doc(para(P1, 'Body')), postId: 8, postType: 'post', lang: 'en', fields: { title: 'News' } });
    render(
      <MemoryRouter>
        <QueryClientProvider client={new QueryClient()}>
          <I18nProvider value={editorI18n()}>
            <EditorProvider editor={h.editor}>
              <DocumentPanel />
            </EditorProvider>
          </I18nProvider>
        </QueryClientProvider>
      </MemoryRouter>,
    );
    expect(screen.getByRole('textbox', { name: 'URL slug' })).toBeTruthy();
    expect(screen.queryByRole('combobox', { name: 'Parent page' })).toBeNull();
    expect(screen.queryByRole('textbox', { name: 'Order' })).toBeNull();
  });

  it('renders nothing for a template or a part', () => {
    const h = makeEditor([], {});
    h.editor.load({ doc: doc(), postId: 7, postType: 'page', lang: 'en', mode: 'template' });
    const client = new QueryClient();
    const view = render(
      <MemoryRouter>
        <QueryClientProvider client={client}>
          <I18nProvider value={editorI18n()}>
            <EditorProvider editor={h.editor}>
              <DocumentPanel />
            </EditorProvider>
          </I18nProvider>
        </QueryClientProvider>
      </MemoryRouter>,
    );
    expect(view.container.querySelector('[data-fo-document-panel]')).toBeNull();
  });
});

describe('PublishPanel', () => {
  it('shows a saved password-protected post as password protected, not public', () => {
    // After a save or a reload the password stays on the server: the field is null, the info says it has one.
    const h = setup(<PublishPanel onClose={() => undefined} />, { password: null });
    act(() => setDocumentInfo(h.editor, { hasPassword: true }));
    const dialog = screen.getByRole('dialog', { name: 'Ready to publish?' });
    const visibility = dialog.querySelector('dd');
    expect(visibility?.textContent).toBe('Password protected');
    act(() => h.editor.actions.setFields({ password: '' }));
    expect(dialog.querySelector('dd')?.textContent).toBe('Public');
  });
});

describe('TitleField', () => {
  it('writes the title, and Enter goes on to the first block', () => {
    const h = setup(<TitleField />);
    const title = screen.getByRole('textbox', { name: 'Title' });
    fireEvent.change(title, { target: { value: 'About\nus' } });
    expect(h.s().fields.title).toBe('About us');
    fireEvent.keyDown(title, { key: 'Enter' });
    expect(h.ui().editingText).toEqual({ id: P1, attr: 'text' });
  });
});
