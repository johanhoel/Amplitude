import type { Router } from 'express';
import type { AppDeps } from '../app.js';
import { notImplemented } from './index.js';

/**
 * Starter sites: list, plan and import (PLAN 7.4, 10.5). Owner: W11.
 * Until P3 every route here answers 501 not_implemented.
 */
export function register(router: Router, _deps: AppDeps): void {
  router.all(['/starters{/*rest}'], notImplemented('P3'));
}
