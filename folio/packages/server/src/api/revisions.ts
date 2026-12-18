// Revisions of a post and one revision's content (PLAN 7.4, 12.11). Mounted before posts.ts. Owner: W4.
// Restoring a revision is a save with `saveReason: 'restore'` through PATCH /posts/:id. Compare is P2.
import type { Request, Response, Router } from 'express';
import type { User } from '@folio/shared/hooks';
import type { AppDeps } from '../app.js';
import { requireUser } from '../auth/guard.js';
import { can } from '../auth/users.js';
import { getRevisionRow, listRevisions, toRevisionView } from '../content/revisions.js';
import { capPostOf, getPostRow, type PostRow } from '../content/rows.js';
import { HttpError } from '../runtime/errors.js';
import { notImplemented } from './index.js';

const ID_RE = /^[1-9]\d{0,15}$/;

function idOf(req: Request): number {
  const raw = String(req.params['id'] ?? '');
  if (!ID_RE.test(raw)) throw new HttpError(404, 'not_found');
  return Number(raw);
}

/** edit_post on the post; 404 for someone who may not read it either, so ids of hidden posts stay unknown. */
async function requireEdit(res: Response, row: PostRow | undefined): Promise<User> {
  const user = requireUser(res);
  if (!row) throw new HttpError(404, 'not_found');
  if (await can(user, 'edit_post', capPostOf(row))) return user;
  if (!(await can(user, 'read_post', capPostOf(row)))) throw new HttpError(404, 'not_found');
  throw new HttpError(403, 'forbidden');
}

export function register(router: Router, deps: AppDeps): void {
  const { db } = deps;

  router.all('/posts/:id/revisions/compare', notImplemented('P2'));

  router.get('/posts/:id/revisions', async (req, res) => {
    const id = idOf(req);
    await requireEdit(res, getPostRow(db, id));
    res.json(listRevisions(db, id));
  });

  router.get('/revisions/:id', async (req, res) => {
    const id = idOf(req);
    const revision = getRevisionRow(db, id);
    if (!revision) {
      requireUser(res);
      throw new HttpError(404, 'not_found');
    }
    await requireEdit(res, getPostRow(db, revision.post_id));
    res.json(toRevisionView(revision));
  });
}
