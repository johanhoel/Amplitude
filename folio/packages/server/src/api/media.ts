import type { Router } from 'express';
import type { AppDeps } from '../app.js';
import { notImplemented } from './index.js';

/**
 * Media library, uploads, image edits and bulk actions (PLAN 7.4, 13.6). Owner: W5.
 * Until P1 every route here answers 501 not_implemented.
 */
export function register(router: Router, _deps: AppDeps): void {
  router.all(['/media{/*rest}'], notImplemented('P1'));
}
