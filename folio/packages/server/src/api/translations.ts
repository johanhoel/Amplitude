import type { Router } from 'express';
import type { AppDeps } from '../app.js';
import { notImplemented } from './index.js';

/**
 * Post translations, translation providers and option translations (PLAN 7.4, 11.6). Mounted before posts.ts. Owner: W12.
 * Until P3 every route here answers 501 not_implemented.
 */
export function register(router: Router, _deps: AppDeps): void {
  router.all(['/posts/:id/translations', '/posts/:id/translation-reviewed', '/posts/:id/source-changes', '/translation-providers', '/translate', '/options/:name/translations'], notImplemented('P3'));
}
