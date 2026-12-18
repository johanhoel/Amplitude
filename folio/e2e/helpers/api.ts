// Logging in through the API (PLAN 16.3, 7.4) instead of the login screen, for specs that test something else.
// `apiLogin` gives a request context with the session cookie and the CSRF token; `storageStateFor` keeps one
// signed-in browser state per demo role, so a spec starts on its screen without typing a password.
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

/** POST /api/v1/auth/login, then GET /api/v1/session for the CSRF token. Throws when the login is refused. */
export async function apiLogin(baseURL: string, account: Credentials): Promise<ApiSession> {
  const api = await request.newContext({ baseURL, extraHTTPHeaders: { Origin: baseURL } });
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

/**
 * The path of a Playwright storageState file signed in as the demo account of `role`, for
 * `test.use({storageState})`. The demo accounts come with packages/server/demo in P1.
 */
export async function storageStateFor(_folio: DemoServer, role: Role): Promise<string> {
  throw new Error(`storageStateFor('${role}') is not implemented until P1: it needs the demo accounts`);
}
