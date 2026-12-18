import type { Router } from 'express';
import type { AppDeps } from '../app.js';
import { notImplemented } from './index.js';

/**
 * The link picker search and the command palette search (PLAN 7.4, 13.17). Owner: W4.
 * Until P1 every route here answers 501 not_implemented.
 */
export function register(router: Router, _deps: AppDeps): void {
  router.all(['/search{/*rest}'], notImplemented('P1'));
}
