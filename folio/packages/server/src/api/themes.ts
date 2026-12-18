import type { Router } from 'express';
import type { AppDeps } from '../app.js';
import { notImplemented } from './index.js';

/**
 * The active theme for the editor, the theme list, activation, install and delete (PLAN 7.4, 8.6). Owner: W6.
 * Until P1 every route here answers 501 not_implemented.
 */
export function register(router: Router, _deps: AppDeps): void {
  router.all(['/theme', '/themes{/*rest}'], notImplemented('P1'));
}
