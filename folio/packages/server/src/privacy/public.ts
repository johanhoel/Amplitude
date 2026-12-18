// The privacy pages under /_folio/privacy/ (PLAN 8.1, 13.12): `GET confirm?token=` shows a Confirm button,
// `POST confirm` confirms, `GET download?token=` serves the zip; 10 per minute per IP. Server-rendered in P2.
import type { Router } from 'express';
import type { AppDeps } from '../app.js';
import { notImplementedError } from '../runtime/errors.js';

/** Mounts the pages on the router app.ts gives for /_folio/privacy. */
export function registerPrivacyPages(router: Router, _deps: AppDeps): void {
  router.all(['/confirm', '/download'], (_req, _res, next) => next(notImplementedError('P2', 'privacy pages')));
}
