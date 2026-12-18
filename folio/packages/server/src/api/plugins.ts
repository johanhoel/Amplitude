import type { Router } from 'express';
import type { AppDeps } from '../app.js';
import { notImplemented } from './index.js';

/**
 * Plugins: list, install, activate, deactivate, purge, delete and settings (PLAN 7.4, 9.4). Owner: W10.
 * Until P3 every route here answers 501 not_implemented.
 */
export function register(router: Router, _deps: AppDeps): void {
  router.all(['/plugins{/*rest}'], notImplemented('P3'));
}
