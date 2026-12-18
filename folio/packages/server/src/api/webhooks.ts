import type { Router } from 'express';
import type { AppDeps } from '../app.js';
import { notImplemented } from './index.js';

/**
 * Outgoing webhooks and their deliveries (PLAN 7.4, 13.13). Owner: W3.
 * Until P2 every route here answers 501 not_implemented.
 */
export function register(router: Router, _deps: AppDeps): void {
  router.all(['/webhooks{/*rest}', '/webhook-deliveries{/*rest}'], notImplemented('P2'));
}
