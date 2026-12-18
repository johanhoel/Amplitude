// Users, invites, profile, preferences and application passwords (PLAN 7.4, 14.11). GET /users/me works from P0;
// the other routes arrive in P2.
import type { Router } from 'express';
import type { AppDeps } from '../app.js';
import { requireCap } from '../auth/guard.js';
import { getUserRow } from '../auth/users.js';
import { HttpError } from '../runtime/errors.js';
import { toMe } from './auth.js';
import { notImplemented } from './index.js';

export function register(router: Router, deps: AppDeps): void {
  const { db } = deps;

  router.get('/users/me', async (_req, res, next) => {
    try {
      const user = await requireCap(res, 'read');
      const row = getUserRow(db, user.id);
      if (!row) throw new HttpError(401, 'unauthenticated');
      res.json({
        ...(await toMe(db, user)),
        nicename: user.nicename,
        bio: row.bio,
        url: row.url,
        avatarMediaId: row.avatar_media_id,
        createdAt: user.createdAt,
        lastLoginAt: user.lastLoginAt,
      });
    } catch (err) {
      next(err);
    }
  });

  router.all(['/users{/*rest}'], notImplemented('P2'));
}
