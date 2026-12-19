import type { Router } from 'express';
import type { AppDeps } from '../app.js';
import { notImplemented } from './index.js';

/**
 * Customize values and the live preview (PLAN 7.4, D37). Owner: W6.
 * Until P2 every route here answers 501 not_implemented.
 */
export function register(router: Router, _deps: AppDeps): void {
  router.all(['/customize{/*rest}'], notImplemented('P2'));
}
