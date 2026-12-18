// Session and login (PLAN 7.4, 14.3, 7.6). GET /session, login, the challenge step and logout work from P0;
// register, lost password, the token routes, confirm-password and the heartbeat arrive in P2.
import { createHash } from 'node:crypto';
import type { Database } from 'better-sqlite3';
import type { Request, Response, Router } from 'express';
import { z } from 'zod';
import type { User } from '@folio/shared/hooks';
import { pluginDomain } from '@folio/shared/i18n';
import type { AppDeps, FolioLocals } from '../app.js';
import { CHALLENGE_ATTEMPTS, challengesFor, getChallenge, startChallenge } from '../auth/challenges.js';
import { PASSWORD_MAX, hashPassword, needsRehash, verifyDummy, verifyPassword } from '../auth/passwords.js';
import { clearSessionCookie, createSession, destroySession, setSessionCookie } from '../auth/sessions.js';
import {
  IP_POLICY,
  USER_POLICY,
  beginAttempt,
  clearFailures,
  ipKey,
  recordFailure,
  userKey,
  type Attempt,
} from '../auth/throttle.js';
import { capabilitiesOf, getUserRow, getUserRowByLogin, toUser } from '../auth/users.js';
import { adminLanguage, requestLanguage, sessionUser } from '../i18n/admin-language.js';
import { translatorFor } from '../i18n/catalogs.js';
import { cookieSecure } from '../runtime/context.js';
import { HttpError, parseWith } from '../runtime/errors.js';
import { applyFiltersOwned, doAction } from '../runtime/hooks.js';
import { notImplemented } from './index.js';

/** The signed-in user as GET /session and login return it (Me, 7.3). */
export interface Me {
  id: number;
  login: string;
  email: string;
  displayName: string;
  role: User['role'];
  locale: string;
  caps: string[];
  avatarUrl: string | null;
  colorScheme: 'system' | 'light' | 'dark';
}

function userMeta(db: Database, userId: number, key: string): unknown {
  const row = db.prepare('SELECT value FROM user_meta WHERE user_id = ? AND key = ?').get(userId, key) as
    | { value: string }
    | undefined;
  if (!row) return null;
  try {
    return JSON.parse(row.value);
  } catch (_e) {
    return null;
  }
}

/** Builds Me for a user: admin language, capabilities after `user.capabilities`, colour scheme. */
export async function toMe(db: Database, user: User): Promise<Me> {
  const scheme = userMeta(db, user.id, 'admin_color_scheme');
  return {
    id: user.id,
    login: user.login,
    email: user.email,
    displayName: user.displayName,
    role: user.role,
    locale: adminLanguage(user, db),
    caps: [...(await capabilitiesOf(user))].sort(),
    avatarUrl: null,
    colorScheme: scheme === 'light' || scheme === 'dark' ? scheme : 'system',
  };
}

// Unknown body keys are a 422 (7.5).
const loginSchema = z.strictObject({
  login: z.string().trim().min(1).max(254),
  password: z.string().min(1).max(PASSWORD_MAX),
  remember: z.boolean().optional().default(false),
});

const challengeSchema = z.strictObject({
  challengeId: z.string().min(10).max(100),
  kind: z.string().min(1).max(100),
  values: z.record(z.string(), z.unknown()),
});

function locals(res: Response): FolioLocals {
  return res.locals as FolioLocals;
}

function retryAfter(until: number): Record<string, string> {
  return { 'Retry-After': String(Math.max(1, Math.ceil((until - Date.now()) / 1000))) };
}

/** Starts a session for a user and answers `{user}` (a new id on every login, 14.3). */
async function signIn(
  deps: AppDeps,
  req: Request,
  res: Response,
  user: User,
  opts: { remember: boolean; method: 'password' | 'challenge' },
): Promise<void> {
  const { db, config } = deps;
  const previous = locals(res).session;
  if (previous) destroySession(db, previous.idHash);
  const session = createSession(db, user.id, {
    remember: opts.remember,
    sessionDays: config.sessionDays,
    ip: req.ip ?? null,
    userAgent: req.get('user-agent') ?? null,
  });
  const now = Date.now();
  db.prepare('UPDATE users SET last_login_at = ? WHERE id = ?').run(now, user.id);
  setSessionCookie(res, session, cookieSecure(req, db));
  const signedIn = { ...user, lastLoginAt: now };
  locals(res).user = signedIn;
  await doAction('auth.login', { user: signedIn, ip: req.ip ?? '', method: opts.method });
  res.json({ user: await toMe(db, signedIn) });
}

export function register(router: Router, deps: AppDeps): void {
  const { db, log } = deps;

  router.get('/session', async (req, res, next) => {
    try {
      const { user, session } = locals(res);
      const adminLang = requestLanguage(req, sessionUser(res), db);
      res.json({
        user: user ? await toMe(db, user) : null,
        csrf: session?.csrf ?? null,
        adminLanguage: adminLang,
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/auth/login', async (req, res, next) => {
    let attempt: (Attempt & { ok: true }) | null = null;
    try {
      const input = parseWith(loginSchema, req.body);
      const ip = req.ip ?? '';
      const lang = requestLanguage(req, null, db);
      const row = getUserRowByLogin(db, input.login);
      // An account has one lock whether its login or its email was typed; a name that matches none has its own.
      const accountKey = userKey(row ? row.login : input.login);
      const started = beginAttempt(db, [
        [ipKey(ip), IP_POLICY],
        [accountKey, USER_POLICY],
      ]);
      if (!started.ok) {
        await doAction('auth.login_failed', { login: input.login, ip, reason: 'locked' });
        throw new HttpError(429, 'rate_limited', undefined, {}, { headers: retryAfter(started.retryAt) });
      }
      attempt = started;
      const failed = async (reason: 'password' | 'disabled'): Promise<never> => {
        const ipLock = recordFailure(db, ipKey(ip), IP_POLICY);
        const userLock = recordFailure(db, accountKey, USER_POLICY);
        started.release();
        await doAction('auth.login_failed', { login: input.login, ip, reason });
        const lock = Math.max(ipLock ?? 0, userLock ?? 0);
        if (lock > 0) throw new HttpError(429, 'rate_limited', undefined, {}, { headers: retryAfter(lock) });
        throw new HttpError(401, 'login_failed');
      };

      const user = row ? toUser(row) : null;
      const filtered = await applyFiltersOwned('auth.before_login', { allow: true }, { login: input.login, ip, user, lang });
      const decision = filtered.value;
      if (!decision.allow) {
        await doAction('auth.login_failed', { login: input.login, ip, reason: 'denied' });
        // The message is a key in the domain of the plugin whose callback refused (9.7), or literal after '='.
        const plugin = filtered.owner === null || filtered.owner === 'core' ? null : filtered.owner;
        const message = decision.message.startsWith('=')
          ? decision.message.slice(1)
          : translatorFor(plugin ? pluginDomain(plugin) : 'admin', lang)(decision.message, decision.vars ?? {});
        log.info('login refused by a filter', { code: decision.code, ...(plugin ? { plugin } : {}) });
        res.status(403).json({ error: { code: decision.code, message, status: 403, requestId: locals(res).requestId } });
        return;
      }

      if (!row || row.password_hash === null) {
        await verifyDummy(input.password);
        await failed('password');
        return;
      }
      const ok = await verifyPassword(input.password, row.password_hash);
      if (!ok) {
        await failed('password');
        return;
      }
      if (row.disabled_at !== null || !user) {
        await failed('disabled');
        return;
      }
      clearFailures(db, accountKey);
      started.release();
      if (needsRehash(row.password_hash)) {
        const hash = await hashPassword(input.password);
        db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hash, row.id);
      }

      const challenges = await challengesFor(user, log);
      if (challenges.length > 0) {
        const kinds = challenges.map((c) => c.id);
        const id = startChallenge(db, user, kinds, { remember: input.remember });
        const tr = (domain: string) => translatorFor(domain, adminLanguage(user, db));
        res.json({
          challenge: {
            id,
            kinds: challenges.map((c) => ({ id: c.id, label: tr(`plugin.${c.owner}`)(c.label), fields: c.fields })),
          },
        });
        return;
      }
      await signIn(deps, req, res, user, { remember: input.remember, method: 'password' });
    } catch (err) {
      next(err);
    } finally {
      attempt?.release();
    }
  });

  router.post('/auth/challenge', async (req, res, next) => {
    try {
      const input = parseWith(challengeSchema, req.body);
      const ip = req.ip ?? '';
      const idHash = createHash('sha256').update(input.challengeId).digest();
      const row = db.prepare('SELECT * FROM auth_challenges WHERE id_hash = ?').get(idHash) as
        | { user_id: number; kinds: string; remember: number; attempts: number; expires_at: number }
        | undefined;
      if (!row || row.expires_at <= Date.now() || row.attempts >= CHALLENGE_ATTEMPTS) {
        if (row) db.prepare('DELETE FROM auth_challenges WHERE id_hash = ?').run(idHash);
        throw new HttpError(401, 'challenge_failed');
      }
      const kinds = JSON.parse(row.kinds) as unknown;
      const def = getChallenge(input.kind);
      const userRow = getUserRow(db, row.user_id);
      if (!def || !Array.isArray(kinds) || !kinds.includes(input.kind) || !userRow || userRow.disabled_at !== null) {
        throw new HttpError(401, 'challenge_failed');
      }
      const user = toUser(userRow);
      // The attempt counts before the plugin checks it, so parallel answers cannot share the five tries (7.6).
      const counted = db
        .prepare('UPDATE auth_challenges SET attempts = attempts + 1 WHERE id_hash = ? AND attempts < ?')
        .run(idHash, CHALLENGE_ATTEMPTS);
      if (counted.changes === 0) throw new HttpError(401, 'challenge_failed');
      let ok = false;
      try {
        ok = await def.verify(user, input.values);
      } catch (e) {
        log.error('challenge verify failed', { plugin: def.owner, challenge: def.id, error: e instanceof Error ? e.message : String(e) });
      }
      if (!ok) {
        await doAction('auth.login_failed', { login: user.login, ip, reason: 'challenge' });
        throw new HttpError(401, 'challenge_failed');
      }
      // A challenge signs in once: of two right answers sent together, the second finds the row gone.
      const consumed = db.prepare('DELETE FROM auth_challenges WHERE id_hash = ?').run(idHash);
      if (consumed.changes === 0) throw new HttpError(401, 'challenge_failed');
      await signIn(deps, req, res, user, { remember: row.remember === 1, method: 'challenge' });
    } catch (err) {
      next(err);
    }
  });

  router.post('/auth/logout', async (req, res, next) => {
    try {
      const { user, session } = locals(res);
      if (!user || !session) throw new HttpError(401, 'unauthenticated');
      destroySession(db, session.idHash);
      clearSessionCookie(res, cookieSecure(req, db));
      await doAction('auth.logout', { user });
      res.status(204).end();
    } catch (err) {
      next(err);
    }
  });

  router.all(['/auth/register', '/auth/lost-password', '/auth/token/:token', '/auth/reset', '/auth/confirm-password'], notImplemented('P2'));
  router.all(['/heartbeat'], notImplemented('P2'));
}
