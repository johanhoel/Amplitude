// Route guards for the API modules (PLAN 6, 7.2): 401 `unauthenticated` without a user, 403 `forbidden` without
// the capability. Routes that need a session (not an application password) use requireSession (7.1).
import type { Response } from 'express';
import type { User } from '@folio/shared/hooks';
import { HttpError } from '../runtime/errors.js';
import type { Session } from './sessions.js';
import { can } from './users.js';

interface GuardLocals {
  user?: User | null;
  session?: Session | null;
  basicAuth?: boolean;
}

/** The signed-in user, or 401 `unauthenticated`. */
export function requireUser(res: Response): User {
  const user = (res.locals as GuardLocals).user;
  if (!user) throw new HttpError(401, 'unauthenticated');
  return user;
}

/** The signed-in user when they hold `cap` (for `object`), else 401 or 403 `forbidden`. */
export async function requireCap(res: Response, cap: string, object?: unknown): Promise<User> {
  const user = requireUser(res);
  if (!(await can(user, cap, object))) throw new HttpError(403, 'forbidden');
  return user;
}

/** The session of a cookie sign-in; 403 `session_required` for an application password (7.1). */
export function requireSession(res: Response): Session {
  const l = res.locals as GuardLocals;
  requireUser(res);
  if (l.basicAuth || !l.session) throw new HttpError(403, 'session_required');
  return l.session;
}
