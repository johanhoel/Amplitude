// The admin's API client (PLAN 7.1, 7.2): JSON in and out under /api/v1, the CSRF header on every call that can
// change state, and errors parsed into ApiError.

export const API_BASE = '/api/v1';

/** The header the server checks on POST, PUT, PATCH and DELETE (7.1). */
export const CSRF_HEADER = 'X-Folio-CSRF';

/** One entry of `error.details` (7.2). */
export interface ApiErrorDetail {
  path?: string;
  message: string;
  blockId?: string;
  [extra: string]: unknown;
}

/** The body of an error response (7.2). */
export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
    status: number;
    requestId?: string;
    details?: ApiErrorDetail[];
  };
}

/**
 * A failed API call. `code` is a code of 7.2, or one of two the admin adds itself: `network_error` (no answer
 * at all) and `bad_response` (an answer that is not in the error shape, such as a proxy's HTML page). `message`
 * is the server's text, already in the user's admin language; it is empty for the two admin codes.
 */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly requestId: string | null;
  readonly details: ApiErrorDetail[];
  /** Seconds from a Retry-After header (429). */
  readonly retryAfter: number | null;

  constructor(
    status: number,
    code: string,
    message: string,
    opts: { requestId?: string | null; details?: ApiErrorDetail[]; retryAfter?: number | null } = {},
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.requestId = opts.requestId ?? null;
    this.details = opts.details ?? [];
    this.retryAfter = opts.retryAfter ?? null;
  }
}

export function isApiError(error: unknown): error is ApiError {
  return error instanceof ApiError;
}

let csrfToken: string | null = null;

/** Keeps the session's CSRF token in memory (from GET /api/v1/session); null after logout. */
export function setCsrfToken(token: string | null): void {
  csrfToken = token;
}

export function getCsrfToken(): string | null {
  return csrfToken;
}

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export type QueryValue = string | number | boolean | null | undefined | readonly (string | number)[];

export interface RequestOptions {
  /** Query parameters; null and undefined are left out, arrays are joined with commas. */
  query?: Readonly<Record<string, QueryValue>>;
  /** A plain value is sent as JSON; FormData as multipart (uploads). */
  body?: unknown;
  headers?: Readonly<Record<string, string>>;
  signal?: AbortSignal;
}

/** `/api/v1` + path + query string. `path` starts with '/'. */
export function apiUrl(path: string, query?: RequestOptions['query']): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value === null || value === undefined) continue;
    params.set(key, Array.isArray(value) ? value.join(',') : String(value));
  }
  const search = params.toString();
  return `${API_BASE}${path}${search ? `?${search}` : ''}`;
}

function isErrorBody(value: unknown): value is ApiErrorBody {
  if (typeof value !== 'object' || value === null || !('error' in value)) return false;
  const error = (value as { error: unknown }).error;
  return (
    typeof error === 'object' &&
    error !== null &&
    typeof (error as { code?: unknown }).code === 'string' &&
    typeof (error as { message?: unknown }).message === 'string'
  );
}

async function toApiError(response: Response): Promise<ApiError> {
  const retry = Number(response.headers.get('Retry-After'));
  const retryAfter = Number.isFinite(retry) && retry > 0 ? retry : null;
  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }
  if (isErrorBody(body)) {
    const { code, message, requestId, details } = body.error;
    return new ApiError(response.status, code, message, {
      requestId: requestId ?? null,
      details: Array.isArray(details) ? details : [],
      retryAfter,
    });
  }
  return new ApiError(response.status, 'bad_response', '', { retryAfter });
}

/**
 * Calls the API and returns the parsed JSON (undefined for 204). Throws ApiError for any status outside 2xx
 * and for network failures. An aborted call rethrows the AbortError.
 */
export async function apiFetch<T>(method: HttpMethod, path: string, opts: RequestOptions = {}): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json', ...opts.headers };
  let body: BodyInit | undefined;
  if (opts.body instanceof FormData) {
    body = opts.body;
  } else if (opts.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(opts.body);
  }
  if (method !== 'GET' && csrfToken !== null) headers[CSRF_HEADER] = csrfToken;

  let response: Response;
  try {
    response = await fetch(apiUrl(path, opts.query), {
      method,
      headers,
      body,
      credentials: 'same-origin',
      signal: opts.signal,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error;
    throw new ApiError(0, 'network_error', '');
  }
  if (!response.ok) throw await toApiError(response);
  if (response.status === 204) return undefined as T;
  const text = await response.text();
  if (text === '') return undefined as T;
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new ApiError(response.status, 'bad_response', '');
  }
}

/** The methods window.Folio.api offers plugin module pages too (PLAN 9.8). */
export const api = {
  get: <T>(path: string, opts?: Omit<RequestOptions, 'body'>) => apiFetch<T>('GET', path, opts),
  post: <T>(path: string, body?: unknown, opts?: RequestOptions) => apiFetch<T>('POST', path, { ...opts, body }),
  put: <T>(path: string, body?: unknown, opts?: RequestOptions) => apiFetch<T>('PUT', path, { ...opts, body }),
  patch: <T>(path: string, body?: unknown, opts?: RequestOptions) => apiFetch<T>('PATCH', path, { ...opts, body }),
  del: <T>(path: string, opts?: RequestOptions) => apiFetch<T>('DELETE', path, opts),
};
