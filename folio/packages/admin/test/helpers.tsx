// Test helpers: a small fake of the API routes the shell uses (7.4) and a render of the whole admin app.
import { ROLE_CAPABILITIES, type Role } from '@folio/shared/caps';
import type { Catalog } from '@folio/shared/i18n';
import { render, waitFor } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { vi } from 'vitest';
import { AdminApp } from '../src/app/AdminApp';
import { CSRF_HEADER, setCsrfToken } from '../src/app/api';
import { ENGLISH_CATALOG } from '../src/app/i18n';
import { createQueryClient } from '../src/app/queryClient';
import { adminRoutes } from '../src/app/router';
import type { LoginResult, Me } from '../src/app/session';

export function demoUser(role: Role, over: Partial<Me> = {}): Me {
  return {
    id: 1,
    login: 'anna',
    email: 'anna@example.com',
    displayName: 'Anna',
    role,
    locale: 'en',
    caps: [...ROLE_CAPABILITIES[role]],
    avatarUrl: null,
    colorScheme: 'system',
    ...over,
  };
}

export function json(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });
}

export function apiError(status: number, code: string, message: string): Response {
  return json(status, { error: { code, message, status, requestId: 'r_test' } });
}

export interface MockCall {
  method: string;
  /** The path under /api/v1. */
  path: string;
  query: URLSearchParams;
  headers: Headers;
  body: unknown;
}

type Handler = (call: MockCall) => Response | Promise<Response>;

export interface MockApiOptions {
  user?: Me | null;
  adminLanguage?: string;
  /** The admin catalog the bundle route serves; default the bundled English. */
  catalog?: Catalog;
  /** What a login with the right password answers; default `{user}` for an administrator. */
  loginResult?: LoginResult;
}

export const GOOD_PASSWORD = 'correct horse battery';

/** A fake of GET /session, GET /i18n/bundle, POST /auth/login, /auth/challenge and /auth/logout. */
export function createMockApi(options: MockApiOptions = {}) {
  const state = {
    user: options.user ?? null,
    csrf: options.user ? 'csrf-1' : (null as string | null),
    adminLanguage: options.adminLanguage ?? 'en',
  };
  const calls: MockCall[] = [];
  const handlers = new Map<string, Handler>();
  const on = (route: string, handler: Handler) => handlers.set(route, handler);

  on('GET /session', () => json(200, { user: state.user, csrf: state.csrf, adminLanguage: state.adminLanguage }));
  on('GET /i18n/bundle', (call) =>
    json(200, { lang: call.query.get('lang') ?? 'en', catalogs: { admin: options.catalog ?? ENGLISH_CATALOG } }),
  );
  on('POST /auth/login', (call) => {
    const body = call.body as { login: string; password: string };
    if (body.password !== GOOD_PASSWORD) return apiError(401, 'login_failed', 'Wrong login or password');
    const result = options.loginResult ?? { user: demoUser('administrator') };
    if ('user' in result) {
      state.user = result.user;
      state.csrf = 'csrf-2';
    }
    return json(200, result);
  });
  on('POST /auth/challenge', () => {
    state.user = demoUser('administrator');
    state.csrf = 'csrf-3';
    return json(200, { user: state.user });
  });
  on('POST /auth/logout', (call) => {
    if (call.headers.get(CSRF_HEADER) !== state.csrf) return apiError(403, 'csrf_failed', 'The form has expired.');
    state.user = null;
    state.csrf = null;
    return new Response(null, { status: 204 });
  });

  const fetchMock = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = new URL(String(input), 'http://localhost');
    const method = (init.method ?? 'GET').toUpperCase();
    const call: MockCall = {
      method,
      path: url.pathname.replace(/^\/api\/v1/, ''),
      query: url.searchParams,
      headers: new Headers(init.headers),
      body: typeof init.body === 'string' ? (JSON.parse(init.body) as unknown) : undefined,
    };
    calls.push(call);
    const handler = handlers.get(`${method} ${call.path}`);
    if (!handler) return apiError(404, 'not_found', 'Not found');
    return handler(call);
  });

  return { fetch: fetchMock, calls, state, on };
}

export type MockApi = ReturnType<typeof createMockApi>;

/** Renders the whole admin (boot gate, i18n, router) at `path`, against the mock API. */
export function renderAdmin(path: string, api: MockApi) {
  vi.stubGlobal('fetch', api.fetch);
  setCsrfToken(null);
  const queryClient = createQueryClient();
  const router = createMemoryRouter(adminRoutes(), { initialEntries: [path] });
  const view = render(<AdminApp queryClient={queryClient} router={router} />);
  return { ...view, router, queryClient };
}

/**
 * Renders the admin at `path` once, waits for the screen's h1 and unmounts it. The first render of a lazy screen
 * transforms the screen's modules and warms up React and Intl; in the full parallel run that alone can outlast
 * the one second a findBy waits. Call it from beforeAll, so that one-time work is setup, not part of a test.
 */
export async function warmUpAdmin(path: string, api: MockApi): Promise<void> {
  const view = renderAdmin(path, api);
  await waitFor(
    () => {
      if (view.container.querySelector('main h1') === null) throw new Error(`${path} has not rendered its heading yet`);
    },
    { timeout: 8000 },
  );
  view.unmount();
  vi.unstubAllGlobals();
}
