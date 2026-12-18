import type { Router } from 'express';
import type { AppDeps } from '../app.js';
import { notImplemented } from './index.js';

/**
 * Posts of every type, post types, autosave, locks, previews, bulk actions, slugs, sanitize and the editor context (PLAN 7.4). Owner: W4.
 * Until P1 every route here answers 501 not_implemented.
 */
export function register(router: Router, _deps: AppDeps): void {
  router.all(['/post-types', '/taxonomies', '/posts{/*rest}', '/slugs/check', '/sanitize', '/editor/context'], notImplemented('P1'));
}
