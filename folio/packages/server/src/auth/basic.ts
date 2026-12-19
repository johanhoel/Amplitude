// HTTP Basic with an application password (PLAN 7.1, 14.11). Accepted on /api/v1 only; with an Authorization
// header the session cookie is ignored and no CSRF check applies. Over plain http only from private addresses.
// Verified passwords are cached 10 min under sha256(login:password); failures count on the login throttle keys,
// taken with beginAttempt before scrypt as the login route does (7.6).
import type { Database } from 'better-sqlite3';
import type { Request } from 'express';
import type { User } from '@folio/shared/hooks';
import { notImplementedError } from '../runtime/errors.js';

/** `{login, password}` from an `Authorization: Basic` header, or null when the header is not Basic. */
export function parseBasic(header: string | undefined): { login: string; password: string } | null {
  if (!header) return null;
  const m = /^Basic\s+([A-Za-z0-9+/=]+)\s*$/i.exec(header);
  if (!m?.[1]) return null;
  const decoded = Buffer.from(m[1], 'base64').toString('utf8');
  const colon = decoded.indexOf(':');
  if (colon <= 0) return null;
  return { login: decoded.slice(0, colon), password: decoded.slice(colon + 1) };
}

/**
 * The user an `Authorization` header names. Throws HttpError 401 `invalid_app_password` (with
 * `WWW-Authenticate: Basic realm="Folio API"`) when it does not verify. Works from P2.
 */
export async function authenticateBasic(_db: Database, _req: Request): Promise<User> {
  throw notImplementedError('P2', 'HTTP Basic with application passwords');
}

/** Drops cached verifications of a user (a revoke takes effect on the next request). */
export function forgetBasicCache(_userId: number): void {
  // Nothing is cached before P2.
}
