import type { Router } from 'express';
import type { AppDeps } from '../app.js';
import { notImplemented } from './index.js';

/**
 * Privacy requests: export and erase by email (PLAN 7.4, 13.12). Owner: W3.
 * Until P2 every route here answers 501 not_implemented.
 */
export function register(router: Router, _deps: AppDeps): void {
  router.all(['/privacy{/*rest}'], notImplemented('P2'));
}
