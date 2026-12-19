// Cross-site request checks (PLAN 7.1, 14.3). API writes need `X-Folio-CSRF` equal to the session's token, an
// Origin (when sent) equal to the site origin or the request's own scheme and host, and no
// `Sec-Fetch-Site: cross-site`. Routes used before a session exists check the Origin alone. Server-rendered forms
// without a session carry an HMAC token of the form id and a time, keyed with `site_secret`.
import { createHmac, timingSafeEqual } from 'node:crypto';
import type { Request } from 'express';

export const CSRF_HEADER = 'x-folio-csrf';
/** How long an anonymous form token stays valid. */
export const FORM_TOKEN_MS = 2 * 3600_000;

export type CsrfFailure = 'csrf_failed' | 'origin_mismatch';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export function isStateChanging(method: string): boolean {
  return !SAFE_METHODS.has(method.toUpperCase());
}

function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** The request's own origin: scheme (after trusted proxy headers) and Host. */
export function requestOrigin(req: Request): string | null {
  const host = req.get('host');
  return host ? `${req.protocol}://${host}` : null;
}

/**
 * The Origin and Sec-Fetch-Site checks. `siteUrl` is the public origin (FOLIO_PUBLIC_URL or the `site_url`
 * option); a request may also come from its own scheme and host.
 */
export function checkOrigin(req: Request, siteUrl: string | null): CsrfFailure | null {
  if (req.get('sec-fetch-site')?.toLowerCase() === 'cross-site') return 'origin_mismatch';
  const origin = req.get('origin');
  if (origin === undefined) return null;
  if (origin === 'null') return 'origin_mismatch';
  const own = requestOrigin(req);
  if (origin === own || (siteUrl !== null && origin === siteUrl)) return null;
  return 'origin_mismatch';
}

/** The full check for an API write with a session: Origin, Sec-Fetch-Site and the CSRF header. */
export function checkCsrf(req: Request, sessionCsrf: string | null, siteUrl: string | null): CsrfFailure | null {
  const origin = checkOrigin(req, siteUrl);
  if (origin) return origin;
  const header = req.get(CSRF_HEADER);
  if (!sessionCsrf || !header || !safeEqual(header, sessionCsrf)) return 'csrf_failed';
  return null;
}

// Anonymous form tokens --------------------------------------------------------------------------------------

function sign(secret: Buffer, formId: string, issued: number): string {
  return createHmac('sha256', secret).update(`form:${formId}:${issued}`).digest('base64url');
}

/** A hidden-field token for an anonymous server-rendered form (14.3): `<issued ms>.<hmac>`. */
export function formToken(secret: Buffer, formId: string, now = Date.now()): string {
  return `${now}.${sign(secret, formId, now)}`;
}

/** True when the token was made for this form with this secret within FORM_TOKEN_MS. */
export function verifyFormToken(secret: Buffer, formId: string, token: unknown, now = Date.now()): boolean {
  if (typeof token !== 'string') return false;
  const dot = token.indexOf('.');
  if (dot <= 0) return false;
  const issued = Number(token.slice(0, dot));
  if (!Number.isInteger(issued) || issued > now + 60_000 || now - issued > FORM_TOKEN_MS) return false;
  return safeEqual(token.slice(dot + 1), sign(secret, formId, issued));
}
