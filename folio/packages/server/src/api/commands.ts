import type { Router } from 'express';
import type { AppDeps } from '../app.js';
import { requireCap } from '../auth/guard.js';
import { commandsFor } from '../extensions/commands.js';
import { adminLanguage } from '../i18n/admin-language.js';

/**
 * GET /api/v1/admin/commands (PLAN 7.4, 13.17), capability `read`. Owner: W10.
 * commandsFor answers an empty list, the documented safe default, until W10 builds api.admin.registerCommand in P3.
 */
export function register(router: Router, deps: AppDeps): void {
  router.get('/admin/commands', async (_req, res, next) => {
    try {
      const user = await requireCap(res, 'read');
      res.json(commandsFor(user, adminLanguage(user, deps.db)));
    } catch (err) {
      next(err);
    }
  });
}
