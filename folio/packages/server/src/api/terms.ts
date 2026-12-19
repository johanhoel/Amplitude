import type { Router } from 'express';
import type { AppDeps } from '../app.js';
import { notImplemented } from './index.js';

/**
 * Categories, tags and plugin taxonomies with per-language names (PLAN 7.4). Owner: W4.
 * Until P2 every route here answers 501 not_implemented.
 */
export function register(router: Router, _deps: AppDeps): void {
  router.all(['/terms{/*rest}'], notImplemented('P2'));
}
