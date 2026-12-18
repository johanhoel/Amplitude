import type { Router } from 'express';
import type { AppDeps } from '../app.js';
import { notImplemented } from './index.js';

/**
 * Menus and menu locations (PLAN 7.4). Owner: W6.
 * Until P2 every route here answers 501 not_implemented.
 */
export function register(router: Router, _deps: AppDeps): void {
  router.all(['/menus{/*rest}', '/menu-locations'], notImplemented('P2'));
}
