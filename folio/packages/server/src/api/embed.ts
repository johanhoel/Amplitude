import type { Router } from 'express';
import type { AppDeps } from '../app.js';
import { notImplemented } from './index.js';

/**
 * Embed URL resolution (PLAN 7.4, 4.5). Owner: W4.
 * Until P1 every route here answers 501 not_implemented.
 */
export function register(router: Router, _deps: AppDeps): void {
  router.all(['/embed{/*rest}'], notImplemented('P1'));
}
