// Response headers (PLAN 14.5). Every response gets the base set; API responses and admin HTML are no-store;
// HSTS only with FOLIO_HSTS=1, an operator choice, since a wrong HSTS locks people out.
import type { RequestHandler, Response } from 'express';

export const BASE_HEADERS: Readonly<Record<string, string>> = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'X-Frame-Options': 'SAMEORIGIN',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()',
};

export const HSTS_VALUE = 'max-age=31536000';

/** Sets the headers of 14.5 that hold for every response. */
export function applyBaseHeaders(res: Response, opts: { hsts: boolean }): void {
  for (const [name, value] of Object.entries(BASE_HEADERS)) res.setHeader(name, value);
  if (opts.hsts) res.setHeader('Strict-Transport-Security', HSTS_VALUE);
  res.removeHeader('X-Powered-By');
}

/** Middleware form of applyBaseHeaders, mounted first in app.ts. */
export function securityHeaders(opts: { hsts: boolean }): RequestHandler {
  return (_req, res, next) => {
    applyBaseHeaders(res, opts);
    next();
  };
}

/** `Cache-Control: no-store` for API responses and admin HTML (14.5). */
export function noStore(res: Response): void {
  res.setHeader('Cache-Control', 'no-store');
}

/**
 * `Referrer-Policy: no-referrer` for pages whose URL is a bearer secret (`/preview/:token`, 14.5): their stylesheets,
 * images and scripts would otherwise carry the full URL in Referer.
 */
export function noReferrer(res: Response): void {
  res.setHeader('Referrer-Policy', 'no-referrer');
}

/** The headers of `/uploads/*` (13.6): the sandboxed CSP; attachment for anything that is not image, video or audio. */
export function uploadHeaders(res: Response, mime: string): void {
  res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self'; media-src 'self'; style-src 'unsafe-inline'; sandbox");
  if (!/^(image|video|audio)\//.test(mime)) res.setHeader('Content-Disposition', 'attachment');
}
