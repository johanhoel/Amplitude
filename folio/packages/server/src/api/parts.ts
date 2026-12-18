import type { Router } from 'express';
import type { AppDeps } from '../app.js';
import { notImplemented } from './index.js';

/**
 * Template parts: header, footer and sidebar per language (PLAN 7.4, 10.4). Owner: W11.
 * Until P2 every route here answers 501 not_implemented.
 */
export function register(router: Router, _deps: AppDeps): void {
  router.all(['/parts{/*rest}'], notImplemented('P2'));
}
