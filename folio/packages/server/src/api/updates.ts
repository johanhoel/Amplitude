import type { Router } from 'express';
import type { AppDeps } from '../app.js';
import { notImplemented } from './index.js';

/**
 * Settings > Updates and the host helper request (PLAN 7.4, 13.15). Owner: W3.
 * Until P2 every route here answers 501 not_implemented.
 */
export function register(router: Router, _deps: AppDeps): void {
  router.all(['/updates{/*rest}'], notImplemented('P2'));
}
