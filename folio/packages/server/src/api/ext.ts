import type { Router } from 'express';
import type { AppDeps } from '../app.js';
import { notImplemented } from './index.js';

/**
 * The admin menu, plugin admin pages, dashboard widgets, resources, actions and plugin routes (PLAN 7.4, 9.8, 9.10). Owner: W10.
 * Until P3 every route here answers 501 not_implemented.
 */
export function register(router: Router, _deps: AppDeps): void {
  router.all(['/admin/menu', '/admin/pages{/*rest}', '/admin/widgets', '/ext{/*rest}'], notImplemented('P3'));
}
