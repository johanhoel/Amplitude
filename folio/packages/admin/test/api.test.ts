import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, ApiError, apiUrl, CSRF_HEADER, setCsrfToken } from '../src/app/api';
import { errorText } from '../src/app/errors';
import { englishI18n } from '../src/app/i18n';

function stubFetch(response: Response | Error) {
  const fn = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => {
    if (response instanceof Error) throw response;
    return response;
  });
  vi.stubGlobal('fetch', fn);
  return fn;
}

function sentHeaders(fn: ReturnType<typeof stubFetch>): Headers {
  return new Headers(fn.mock.calls[0]?.[1]?.headers);
}

afterEach(() => {
  vi.unstubAllGlobals();
  setCsrfToken(null);
});

describe('api client', () => {
  it('builds /api/v1 URLs with the query', () => {
    expect(apiUrl('/posts', { page: 2, status: ['draft', 'published'], search: null, lang: undefined })).toBe(
      '/api/v1/posts?page=2&status=draft%2Cpublished',
    );
    expect(apiUrl('/session')).toBe('/api/v1/session');
  });

  it('sends the CSRF header on calls that change state, not on GET', async () => {
    setCsrfToken('token-1');
    const get = stubFetch(new Response('{"ok":true}', { status: 200 }));
    await api.get('/session');
    expect(sentHeaders(get).has(CSRF_HEADER)).toBe(false);

    const post = stubFetch(new Response(null, { status: 204 }));
    await expect(api.post('/auth/logout')).resolves.toBeUndefined();
    expect(sentHeaders(post).get(CSRF_HEADER)).toBe('token-1');
    expect(post.mock.calls[0]?.[1]?.method).toBe('POST');
  });

  it('sends JSON bodies with their content type', async () => {
    const post = stubFetch(new Response('{"user":null}', { status: 200 }));
    await api.post('/auth/login', { login: 'anna', password: 'x', remember: false });
    expect(sentHeaders(post).get('Content-Type')).toBe('application/json');
    expect(post.mock.calls[0]?.[1]?.body).toBe('{"login":"anna","password":"x","remember":false}');
  });

  it('parses the error shape of PLAN 7.2', async () => {
    stubFetch(
      new Response(
        JSON.stringify({
          error: {
            code: 'validation_failed',
            message: 'Heading level must be between 1 and 6.',
            status: 422,
            requestId: 'r_8f2k1x',
            details: [{ path: 'doc.blocks[3].attrs.level', message: 'Must be 6 or less', blockId: 'b_k3j9x0q2ma' }],
          },
        }),
        { status: 422, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    const error = await api.patch('/posts/1', {}).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    const apiErr = error as ApiError;
    expect(apiErr.status).toBe(422);
    expect(apiErr.code).toBe('validation_failed');
    expect(apiErr.message).toBe('Heading level must be between 1 and 6.');
    expect(apiErr.requestId).toBe('r_8f2k1x');
    expect(apiErr.details[0]?.blockId).toBe('b_k3j9x0q2ma');
  });

  it('reads Retry-After on a 429', async () => {
    stubFetch(
      new Response(JSON.stringify({ error: { code: 'rate_limited', message: 'Too many tries.', status: 429 } }), {
        status: 429,
        headers: { 'Retry-After': '30' },
      }),
    );
    const error = (await api.post('/auth/login', {}).catch((e: unknown) => e)) as ApiError;
    expect(error.code).toBe('rate_limited');
    expect(error.retryAfter).toBe(30);
  });

  it('turns a page that is not the error shape into bad_response', async () => {
    stubFetch(new Response('<html>Bad gateway</html>', { status: 502 }));
    const error = (await api.get('/session').catch((e: unknown) => e)) as ApiError;
    expect(error.code).toBe('bad_response');
    expect(error.status).toBe(502);
    expect(errorText(error, englishI18n().t)).toBe('The server sent an answer Folio cannot read (HTTP 502).');
  });

  it('turns a failed request into network_error', async () => {
    stubFetch(new TypeError('Failed to fetch'));
    const error = (await api.get('/session').catch((e: unknown) => e)) as ApiError;
    expect(error.code).toBe('network_error');
    expect(error.status).toBe(0);
    expect(errorText(error, englishI18n().t)).toMatch(/cannot reach the server/);
  });

  it('shows the server message when there is one', () => {
    const error = new ApiError(401, 'login_failed', 'Wrong login or password');
    expect(errorText(error, englishI18n().t)).toBe('Wrong login or password');
    expect(errorText(new Error('boom'), englishI18n().t)).toBe('Something went wrong. Try again.');
  });
});
