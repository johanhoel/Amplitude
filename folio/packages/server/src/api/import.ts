import type { Router } from 'express';
import type { AppDeps } from '../app.js';
import { notImplemented } from './index.js';

/**
 * Site export and WordPress (WXR) import (PLAN 7.4, 13.16). Owner: W4.
 * Until their phase (P2, P3) the routes here answer 501 not_implemented.
 */
export function register(router: Router, _deps: AppDeps): void {
  router.all(['/export{/*rest}'], notImplemented('P2'));
  router.all(['/import{/*rest}'], notImplemented('P3'));
}
