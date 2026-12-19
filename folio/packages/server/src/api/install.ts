// Install status (PLAN 7.4, 13.2): public, and the one API route that answers before the site is installed.
// The wizard itself is server-rendered under /install (install/wizard.ts).
import type { Router } from 'express';
import type { AppDeps } from '../app.js';
import { hasUsers } from '../auth/users.js';

export function register(router: Router, deps: AppDeps): void {
  router.get('/install/status', (_req, res) => {
    res.json({ installed: hasUsers(deps.db) });
  });
}
