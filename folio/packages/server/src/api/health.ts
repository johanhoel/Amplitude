import type { Router } from 'express';
import type { AppDeps } from '../app.js';
import { notImplemented } from './index.js';

/**
 * Tools > Site health and its report (PLAN 7.4, 13.9). /healthz is in app.ts. Owner: W3.
 * Until P2 every route here answers 501 not_implemented.
 */
export function register(router: Router, _deps: AppDeps): void {
  router.all(['/site-health{/*rest}'], notImplemented('P2'));
}
