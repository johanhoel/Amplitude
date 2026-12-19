import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { CSRF_HEADER } from '../src/app/api';
import { createMockApi, demoUser, renderAdmin, warmUpAdmin } from './helpers';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  document.documentElement.removeAttribute('data-scheme');
});

beforeAll(() => warmUpAdmin('/', createMockApi({ user: demoUser('administrator') })));

/** Elements Tab reaches, in document order. */
function tabbable(root: ParentNode = document.body): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), input, select, textarea, [tabindex]')).filter(
    (el) => el.tabIndex >= 0,
  );
}

describe('admin shell', () => {
  it('renders the dashboard inside the shell for a signed-in user', async () => {
    const api = createMockApi({ user: demoUser('administrator') });
    renderAdmin('/', api);
    expect(await screen.findByRole('heading', { level: 1, name: 'Dashboard' })).toBeTruthy();
    expect(screen.getByRole('main').id).toBe('fo-main');
    expect(screen.getByRole('navigation', { name: 'Main menu' })).toBeTruthy();
    await waitFor(() => expect(document.title).toBe('Dashboard ‹ Folio'));
    // The shell itself asks for the session and the bundle only; the dashboard's own calls are tested in
    // screens/dashboard.test.tsx.
    const shellCalls = api.calls.filter((call) => call.path !== '/posts' && call.path !== '/media');
    expect(shellCalls.map((call) => `${call.method} ${call.path}`)).toEqual(['GET /session', 'GET /i18n/bundle']);
    expect(document.documentElement.dataset['scheme']).toBe('system');
    expect(document.documentElement.lang).toBe('en');
  });

  it('puts the skip link first, and it moves focus to main', async () => {
    renderAdmin('/', createMockApi({ user: demoUser('administrator') }));
    await screen.findByRole('heading', { level: 1, name: 'Dashboard' });
    const first = tabbable()[0];
    expect(first?.textContent).toBe('Skip to content');
    fireEvent.click(first as HTMLElement);
    expect(document.activeElement).toBe(screen.getByRole('main'));
  });

  it('opens the menu drawer from the menu button and closes it with Escape', async () => {
    renderAdmin('/', createMockApi({ user: demoUser('administrator') }));
    await screen.findByRole('heading', { level: 1, name: 'Dashboard' });
    const toggle = screen.getByRole('button', { name: 'Menu' });
    const nav = screen.getByRole('navigation', { name: 'Main menu' });
    expect(toggle.getAttribute('aria-controls')).toBe(nav.id);
    expect(toggle.getAttribute('aria-expanded')).toBe('false');

    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    toggle.focus();
    fireEvent.keyDown(toggle, { key: 'Escape' });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');

    fireEvent.click(toggle);
    const link = within(nav).getByRole('link', { name: 'Posts' });
    link.focus();
    fireEvent.keyDown(link, { key: 'Escape' });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(toggle);
  });

  it('has exactly one polite and one assertive live region', async () => {
    renderAdmin('/', createMockApi({ user: demoUser('editor') }));
    await screen.findByRole('heading', { level: 1, name: 'Dashboard' });
    expect(document.querySelectorAll('[aria-live="polite"]')).toHaveLength(1);
    expect(document.querySelectorAll('[aria-live="assertive"]')).toHaveLength(1);
  });

  it('marks the current menu entry and shows its group', async () => {
    renderAdmin('/settings/general', createMockApi({ user: demoUser('administrator') }));
    await screen.findByRole('heading', { level: 1, name: 'Settings' });
    const nav = screen.getByRole('navigation', { name: 'Main menu' });
    const current = within(nav).getByRole('link', { name: 'General' });
    expect(current.getAttribute('aria-current')).toBe('page');
    expect(within(nav).getByRole('link', { name: 'Permalinks' }).getAttribute('aria-current')).toBeNull();
    expect(within(nav).queryByRole('link', { name: 'All posts' })).toBeNull();
    await waitFor(() => expect(document.title).toBe('Settings ‹ Folio'));
  });

  it('builds the menu from the user capabilities', async () => {
    renderAdmin('/', createMockApi({ user: demoUser('subscriber') }));
    await screen.findByRole('heading', { level: 1, name: 'Dashboard' });
    const links = within(screen.getByRole('navigation', { name: 'Main menu' })).getAllByRole('link');
    expect(links.map((link) => link.textContent)).toEqual(['Dashboard', 'Profile']);
  });

  it('refuses a screen the role may not open', async () => {
    renderAdmin('/plugins', createMockApi({ user: demoUser('author') }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Not allowed' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Plugins' })).toBeNull();
  });

  it('shows a not-found screen for an unknown admin path', async () => {
    renderAdmin('/no-such-screen', createMockApi({ user: demoUser('administrator') }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Page not found' })).toBeTruthy();
  });

  it('sends a visitor to the login and back to the screen afterwards', async () => {
    const api = createMockApi({ user: null });
    const { router } = renderAdmin('/settings/general', api);
    await screen.findByRole('heading', { level: 1, name: 'Log in' });
    expect(router.state.location.pathname).toBe('/login');
    expect(router.state.location.search).toBe('?next=%2Fsettings%2Fgeneral');

    fireEvent.change(screen.getByLabelText(/Username or email address/), { target: { value: 'anna' } });
    fireEvent.change(screen.getByLabelText(/Password/), { target: { value: 'correct horse battery' } });
    fireEvent.click(screen.getByRole('button', { name: 'Log in' }));

    expect(await screen.findByRole('heading', { level: 1, name: 'Settings' })).toBeTruthy();
    expect(router.state.location.pathname).toBe('/settings/general');
  });

  it('logs out with the CSRF header and lands on the login screen', async () => {
    const api = createMockApi({ user: demoUser('administrator') });
    const { router } = renderAdmin('/', api);
    await screen.findByRole('heading', { level: 1, name: 'Dashboard' });
    fireEvent.click(screen.getByRole('button', { name: 'Log out' }));

    expect(await screen.findByText('You are logged out.')).toBeTruthy();
    const logout = api.calls.find((call) => call.path === '/auth/logout');
    expect(logout?.method).toBe('POST');
    expect(logout?.headers.get(CSRF_HEADER)).toBe('csrf-1');
    expect(router.state.location.pathname).toBe('/login');
    expect(api.state.user).toBeNull();
  });

  it('uses the language of the session for the bundle', async () => {
    const api = createMockApi({
      user: demoUser('administrator', { locale: 'sv' }),
      adminLanguage: 'sv',
      catalog: { 'shell.screen.dashboard': 'Adminpanel', 'shell.skip_link': 'Hoppa till innehållet' },
    });
    renderAdmin('/', api);
    expect(await screen.findByRole('heading', { level: 1, name: 'Adminpanel' })).toBeTruthy();
    expect(screen.getByText('Hoppa till innehållet')).toBeTruthy();
    expect(api.calls.find((call) => call.path === '/i18n/bundle')?.query.get('lang')).toBe('sv');
    expect(document.documentElement.lang).toBe('sv');
  });

  it('follows the dark scheme the user chose', async () => {
    renderAdmin('/', createMockApi({ user: demoUser('administrator', { colorScheme: 'dark' }) }));
    await screen.findByRole('heading', { level: 1, name: 'Dashboard' });
    expect(document.documentElement.dataset['scheme']).toBe('dark');
  });

  it('shows the boot error when the server cannot be reached', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const api = createMockApi();
    api.fetch.mockImplementation(async () => {
      throw new TypeError('Failed to fetch');
    });
    renderAdmin('/', api);
    expect(await screen.findByRole('heading', { level: 1, name: 'The admin cannot start' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
  });
});
