// Logging in through the API (PLAN 16.3, 7.4) instead of the login screen, for specs that test something else.
// `apiLogin` gives a request context with the session cookie and the CSRF token; `storageStateFor` keeps one
// signed-in browser state per demo role and worker, so a spec starts on its screen without typing a password.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { request, type APIRequestContext } from '@playwright/test';
import type { Role } from '@folio/shared/caps';
import type { Credentials } from './auth.js';
import type { DemoServer } from './server.js';

export interface ApiSession {
  /** Sends the session cookie; give `headers()` with every write. */
  api: APIRequestContext;
  /** The headers an API write needs (7.1): the CSRF token and the site's own Origin. */
  headers(): Record<string, string>;
  /** POST /api/v1/auth/logout, then disposes the context. */
  logout(): Promise<void>;
}

/** The demo account of each role (packages/server/demo/demo.ts); they all have the demo password. */
export const DEMO_LOGINS: Readonly<Record<Role, string>> = {
  administrator: 'demo',
  editor: 'demo-editor',
  author: 'demo-author',
  contributor: 'demo-contributor',
  subscriber: 'demo-subscriber',
};

/** The display names the demo gives those accounts, as the admin shows them. */
export const DEMO_NAMES: Readonly<Record<Role, string>> = {
  administrator: 'Astrid',
  editor: 'Elin',
  author: 'Jonas',
  contributor: 'Nils',
  subscriber: 'Maja',
};

/** POST /api/v1/auth/login, then GET /api/v1/session for the CSRF token. Throws when the login is refused. */
export async function apiLogin(baseURL: string, account: Credentials): Promise<ApiSession> {
  // An empty storageState on purpose: inside a test, request.newContext() takes the test's own storageState by
  // default, and a login that sends the browser's cookie ends the browser's session (signIn replaces it).
  // `Connection: close` because this client does not retry: the server closes a keep-alive connection after about 5 s
  // idle, and a request sent on it just then failed with "socket hang up" (browsers resend such a request).
  const api = await request.newContext({
    baseURL,
    extraHTTPHeaders: { Origin: baseURL, Connection: 'close' },
    storageState: { cookies: [], origins: [] },
  });
  const res = await api.post('/api/v1/auth/login', { data: { login: account.login, password: account.password } });
  if (!res.ok()) {
    const body = await res.text();
    await api.dispose();
    throw new Error(`login as ${account.login} answered ${res.status()}: ${body}`);
  }
  const session = (await (await api.get('/api/v1/session')).json()) as { csrf: string | null };
  if (!session.csrf) {
    await api.dispose();
    throw new Error(`login as ${account.login} gave no session`);
  }
  const csrf = session.csrf;
  const headers = (): Record<string, string> => ({ 'X-Folio-CSRF': csrf });
  return {
    api,
    headers,
    async logout() {
      const out = await api.post('/api/v1/auth/logout', { headers: headers() });
      await api.dispose();
      if (out.status() !== 204) throw new Error(`logout answered ${out.status()}`);
    },
  };
}

/** Signs in as the demo account of `role` on the worker's server. */
export function apiLoginAs(folio: DemoServer, role: Role): Promise<ApiSession> {
  return apiLogin(folio.url, { login: DEMO_LOGINS[role], password: folio.password });
}

let stateDir: string | null = null;
const states = new Map<string, Promise<string>>();

async function writeState(folio: DemoServer, role: Role, file: string): Promise<string> {
  const session = await apiLoginAs(folio, role);
  try {
    await session.api.storageState({ path: file });
  } finally {
    // The session stays valid: the context is closed without logging out.
    await session.api.dispose();
  }
  return file;
}

/**
 * The path of a Playwright storageState file signed in as the demo account of `role`, for
 * `test.use({storageState})` or a fixture. One login per role and worker; the file lives in a temp folder that is
 * removed when the worker ends.
 */
export function storageStateFor(folio: DemoServer, role: Role): Promise<string> {
  const key = `${folio.url}|${role}`;
  let state = states.get(key);
  if (state === undefined) {
    if (stateDir === null) {
      const dir = mkdtempSync(join(tmpdir(), 'folio-e2e-state-'));
      // The files hold session cookies of this worker's server; they go when the worker process ends.
      process.once('exit', () => rmSync(dir, { recursive: true, force: true }));
      stateDir = dir;
    }
    state = writeState(folio, role, join(stateDir, `${encodeURIComponent(folio.url)}-${role}.json`));
    // A failed login is not cached, so the next spec tries again and reports its own error.
    state.catch(() => states.delete(key));
    states.set(key, state);
  }
  return state;
}
