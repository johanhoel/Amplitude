import type { Router } from 'express';
import type { AppDeps } from '../app.js';
import { notImplemented } from './index.js';

/**
 * Content languages and Settings > Languages (PLAN 7.4, 11.4). Mounted before settings.ts. Owner: W12.
 * Until P3 every route here answers 501 not_implemented.
 */
export function register(router: Router, _deps: AppDeps): void {
  router.all(['/languages{/*rest}', '/settings/languages'], notImplemented('P3'));
}
