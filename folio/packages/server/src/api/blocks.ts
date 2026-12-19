import type { Router } from 'express';
import type { AppDeps } from '../app.js';
import { notImplemented } from './index.js';

/**
 * Plugin block definitions, server block previews, tokens and document panels (PLAN 7.4, 12.6). Owner: W10.
 * Until P3 every route here answers 501 not_implemented.
 */
export function register(router: Router, _deps: AppDeps): void {
  router.all(['/blocks{/*rest}', '/tokens', '/document-panels'], notImplemented('P3'));
}
