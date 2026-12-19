import type { Router } from 'express';
import type { AppDeps } from '../app.js';
import { notImplemented } from './index.js';

/**
 * Page templates, patterns and the full-page render preview (PLAN 7.4, 10.2, 10.3). Owner: W11.
 * Until P3 every route here answers 501 not_implemented.
 */
export function register(router: Router, _deps: AppDeps): void {
  router.all(['/templates{/*rest}', '/patterns{/*rest}', '/render/preview'], notImplemented('P3'));
}
