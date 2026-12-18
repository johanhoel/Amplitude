import type { Router } from 'express';
import type { AppDeps } from '../app.js';
import { notImplemented } from './index.js';

/**
 * Comments and moderation (PLAN 7.4, 13.7). Owner: W7.
 * Until P2 every route here answers 501 not_implemented.
 */
export function register(router: Router, _deps: AppDeps): void {
  router.all(['/comments{/*rest}'], notImplemented('P2'));
}
