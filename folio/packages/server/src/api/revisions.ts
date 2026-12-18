import type { Router } from 'express';
import type { AppDeps } from '../app.js';
import { notImplemented } from './index.js';

/**
 * Revisions and revision compare (PLAN 7.4, 12.11). Mounted before posts.ts. Owner: W4.
 * Until P1 every route here answers 501 not_implemented.
 */
export function register(router: Router, _deps: AppDeps): void {
  router.all(['/posts/:id/revisions{/*rest}', '/revisions{/*rest}'], notImplemented('P1'));
}
