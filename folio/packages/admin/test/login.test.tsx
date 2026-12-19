import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createMockApi, demoUser, GOOD_PASSWORD, renderAdmin } from './helpers';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function openLogin(api = createMockApi()) {
  const view = renderAdmin('/login', api);
  await screen.findByRole('heading', { level: 1, name: 'Log in' });
  return { ...view, api };
}

function loginField(): HTMLInputElement {
  return screen.getByLabelText(/Username or email address/) as HTMLInputElement;
}

function passwordField(): HTMLInputElement {
  return screen.getByLabelText(/^Password/) as HTMLInputElement;
}

describe('login screen', () => {
  it('has the autocomplete tokens password managers need', async () => {
    await openLogin();
    expect(loginField().getAttribute('autocomplete')).toBe('username');
    expect(passwordField().getAttribute('autocomplete')).toBe('current-password');
    expect(passwordField().type).toBe('password');
    expect(screen.getByRole('checkbox', { name: 'Remember me' })).toBeTruthy();
    await waitFor(() => expect(document.title).toBe('Log in ‹ Folio'));
  });

  it('lists empty fields in a summary linked to them', async () => {
    const { api } = await openLogin();
    fireEvent.click(screen.getByRole('button', { name: 'Log in' }));

    const heading = await screen.findByRole('heading', { name: 'There are 2 problems with this form' });
    expect(document.activeElement).toBe(heading.closest('[tabindex]'));
    const login = loginField();
    expect(login.getAttribute('aria-invalid')).toBe('true');
    const describedBy = login.getAttribute('aria-describedby') ?? '';
    expect(document.getElementById(describedBy)?.textContent).toBe('Enter your username or email address.');

    fireEvent.click(screen.getByRole('link', { name: 'Enter your password.' }));
    expect(document.activeElement).toBe(passwordField());
    expect(api.calls.some((call) => call.path === '/auth/login')).toBe(false);
  });

  it('shows the server message for a wrong password and says it aloud', async () => {
    const { api } = await openLogin();
    fireEvent.change(loginField(), { target: { value: 'anna@example.com' } });
    fireEvent.change(passwordField(), { target: { value: 'not it' } });
    fireEvent.click(screen.getByRole('button', { name: 'Log in' }));

    expect(await screen.findByText('Wrong login or password', { selector: 'p, div' })).toBeTruthy();
    await waitFor(() =>
      expect(document.querySelector('[aria-live="assertive"]')?.textContent).toBe('Wrong login or password'),
    );
    expect(passwordField().value).toBe('');
    expect(loginField().value).toBe('anna@example.com');
    const call = api.calls.find((c) => c.path === '/auth/login');
    expect(call?.body).toEqual({ login: 'anna@example.com', password: 'not it', remember: false });
  });

  it('signs in, reads the session again and opens the dashboard', async () => {
    const { api, router } = await openLogin();
    fireEvent.change(loginField(), { target: { value: 'anna' } });
    fireEvent.change(passwordField(), { target: { value: GOOD_PASSWORD } });
    fireEvent.click(screen.getByRole('checkbox', { name: 'Remember me' }));
    fireEvent.click(screen.getByRole('button', { name: 'Log in' }));

    expect(await screen.findByRole('heading', { level: 1, name: 'Dashboard' })).toBeTruthy();
    expect(router.state.location.pathname).toBe('/');
    expect(api.calls.find((c) => c.path === '/auth/login')?.body).toMatchObject({ remember: true });
    expect(api.calls.filter((c) => c.path === '/session')).toHaveLength(2);
  });

  it('asks for the second factor when the server answers with a challenge', async () => {
    const api = createMockApi({
      loginResult: {
        challenge: {
          id: 'ch_1',
          kinds: [{ id: 'totp', label: 'Code from your app', fields: { code: { type: 'text', label: '=Code' } } }],
        },
      },
    });
    await openLogin(api);
    fireEvent.change(loginField(), { target: { value: 'anna' } });
    fireEvent.change(passwordField(), { target: { value: GOOD_PASSWORD } });
    fireEvent.click(screen.getByRole('button', { name: 'Log in' }));

    const code = (await screen.findByLabelText(/^Code/)) as HTMLInputElement;
    expect(code.getAttribute('autocomplete')).toBe('one-time-code');
    fireEvent.change(code, { target: { value: '123456' } });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));

    expect(await screen.findByRole('heading', { level: 1, name: 'Dashboard' })).toBeTruthy();
    expect(api.calls.find((c) => c.path === '/auth/challenge')?.body).toEqual({
      challengeId: 'ch_1',
      kind: 'totp',
      values: { code: '123456' },
    });
  });

  it('sends a signed-in user on to the dashboard', async () => {
    renderAdmin('/login', createMockApi({ user: demoUser('author') }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Dashboard' })).toBeTruthy();
  });
});
