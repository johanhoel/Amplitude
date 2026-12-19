import type { Router } from 'express';
import type { AppDeps } from '../app.js';
import { notImplemented } from './index.js';

/**
 * Editor text actions and their streams (PLAN 7.4, 12.15). Owner: W10.
 * Until P3 every route here answers 501 not_implemented.
 */
export function register(router: Router, _deps: AppDeps): void {
  router.all(['/editor/text-actions{/*rest}'], notImplemented('P3'));
}
