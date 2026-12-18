import type { Router } from 'express';
import type { AppDeps } from '../app.js';
import { notImplemented } from './index.js';

/**
 * Settings sections and the privacy page button (PLAN 7.4). Owner: W3.
 * Until P2 every route here answers 501 not_implemented.
 */
export function register(router: Router, _deps: AppDeps): void {
  router.all(['/settings{/*rest}'], notImplemented('P2'));
}
