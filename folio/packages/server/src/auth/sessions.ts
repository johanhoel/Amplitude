// Sessions (PLAN 14.3, 7.1, D17). The cookie holds a 32-byte random value; the database keeps its sha256 only.
// "Remember me" sessions last FOLIO_SESSION_DAYS from login; other sessions are browser-session cookies with a
// 12 h idle limit on the server. `last_seen_at` is written at most once a minute.
import { createHash, randomBytes } from 'node:crypto';
import type { Database } from 'better-sqlite3';
import type { Request, Response } from 'express';
import type { User } from '@folio/shared/hooks';
import { getUserRow, toUser } from './users.js';

export const COOKIE_PLAIN = 'folio_sid';
export const COOKIE_SECURE = '__Host-folio_sid';
export const IDLE_MS = 12 * 3600_000;
export const TOUCH_MS = 60_000;
const DAY_MS = 24 * 3600_000;

/**
 * The cookie value is a one-letter kind and the random value: `p` for a persistent ("Remember me") session, `s` for
 * a browser session. The kind decides how the expiry moves; the hash covers both.
 */
type Kind = 'p' | 's';

export interface SessionRow {
  id_hash: Buffer;
  user_id: number;
  csrf_token: string;
  created_at: number;
  last_seen_at: number;
  expires_at: number;
  reauth_until: number | null;
  ip: string | null;
  user_agent: string | null;
}

export interface Session {
  idHash: Buffer;
  userId: number;
  csrf: string;
  createdAt: number;
  lastSeenAt: number;
  expiresAt: number;
  reauthUntil: number | null;
  persistent: boolean;
}

export interface NewSession {
  /** The cookie value. Never stored or logged. */
  token: string;
  csrf: string;
  expiresAt: number;
  persistent: boolean;
}

export function hashToken(token: string): Buffer {
  return createHash('sha256').update(token).digest();
}

function toSession(row: SessionRow, persistent: boolean): Session {
  return {
    idHash: row.id_hash,
    userId: row.user_id,
    csrf: row.csrf_token,
    createdAt: row.created_at,
    lastSeenAt: row.last_seen_at,
    expiresAt: row.expires_at,
    reauthUntil: row.reauth_until,
    persistent,
  };
}

export interface CreateSessionOptions {
  remember: boolean;
  sessionDays: number;
  ip?: string | null;
  userAgent?: string | null;
  now?: number;
}

/** Creates a session row and returns the cookie value and the CSRF token. */
export function createSession(db: Database, userId: number, opts: CreateSessionOptions): NewSession {
  const now = opts.now ?? Date.now();
  const kind: Kind = opts.remember ? 'p' : 's';
  const token = `${kind}${randomBytes(32).toString('base64url')}`;
  const csrf = randomBytes(32).toString('base64url');
  const expiresAt = opts.remember ? now + opts.sessionDays * DAY_MS : now + IDLE_MS;
  db.prepare(
    `INSERT INTO sessions (id_hash, user_id, csrf_token, created_at, last_seen_at, expires_at, ip, user_agent)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(hashToken(token), userId, csrf, now, now, expiresAt, opts.ip ?? null, (opts.userAgent ?? '').slice(0, 512) || null);
  return { token, csrf, expiresAt, persistent: opts.remember };
}

/**
 * The session and user for a cookie value, or null when it is unknown, expired, or its user is disabled. Expired
 * rows are deleted on sight; the idle expiry of a browser session moves forward on use.
 */
export function loadSession(db: Database, token: string, now = Date.now()): { session: Session; user: User } | null {
  if (token.length < 10 || token.length > 100) return null;
  const kind = token[0];
  if (kind !== 'p' && kind !== 's') return null;
  const idHash = hashToken(token);
  const row = db.prepare('SELECT * FROM sessions WHERE id_hash = ?').get(idHash) as SessionRow | undefined;
  if (!row) return null;
  if (row.expires_at <= now) {
    db.prepare('DELETE FROM sessions WHERE id_hash = ?').run(idHash);
    return null;
  }
  const userRow = getUserRow(db, row.user_id);
  if (!userRow || userRow.disabled_at !== null) return null;
  if (now - row.last_seen_at >= TOUCH_MS) {
    const expires = kind === 's' ? now + IDLE_MS : row.expires_at;
    db.prepare('UPDATE sessions SET last_seen_at = ?, expires_at = ? WHERE id_hash = ?').run(now, expires, idHash);
    row.last_seen_at = now;
    row.expires_at = expires;
  }
  return { session: toSession(row, kind === 'p'), user: toUser(userRow) };
}

export function destroySession(db: Database, idHash: Buffer): void {
  db.prepare('DELETE FROM sessions WHERE id_hash = ?').run(idHash);
}

/** Ends every session of a user, or every other one (14.3: password change, reset, logout everywhere). */
export function destroyUserSessions(db: Database, userId: number, except?: Buffer): number {
  if (except) return db.prepare('DELETE FROM sessions WHERE user_id = ? AND id_hash <> ?').run(userId, except).changes;
  return db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId).changes;
}

/** Sets `reauth_until` (POST /auth/confirm-password, 5 min). */
export function setReauth(db: Database, idHash: Buffer, until: number): void {
  db.prepare('UPDATE sessions SET reauth_until = ? WHERE id_hash = ?').run(until, idHash);
}

/** Deletes expired sessions (task core.sessions_cleanup). */
export function purgeExpiredSessions(db: Database, now = Date.now()): number {
  return db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(now).changes;
}

// Cookies ----------------------------------------------------------------------------------------------------

/** Parses the Cookie header; the first value of a repeated name wins. */
export function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i <= 0) continue;
    const name = part.slice(0, i).trim();
    if (name === '' || name in out) continue;
    let value = part.slice(i + 1).trim();
    if (value.startsWith('"') && value.endsWith('"')) value = value.slice(1, -1);
    try {
      out[name] = decodeURIComponent(value);
    } catch (_e) {
      out[name] = value;
    }
  }
  return out;
}

/** The session cookie's name: `__Host-folio_sid` when the cookie is Secure (14.3). */
export function sessionCookieName(secure: boolean): string {
  return secure ? COOKIE_SECURE : COOKIE_PLAIN;
}

/** The session cookie value of a request, read under the name the request's security calls for. */
export function readSessionCookie(req: Request, secure: boolean): string | null {
  return parseCookies(req.headers.cookie)[sessionCookieName(secure)] ?? null;
}

/** Sets the session cookie: HttpOnly, SameSite=Lax, Path=/, Secure with the __Host- name over HTTPS. */
export function setSessionCookie(res: Response, created: NewSession, secure: boolean): void {
  res.cookie(sessionCookieName(secure), created.token, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    secure,
    ...(created.persistent ? { expires: new Date(created.expiresAt) } : {}),
  });
}

export function clearSessionCookie(res: Response, secure: boolean): void {
  res.clearCookie(sessionCookieName(secure), { httpOnly: true, sameSite: 'lax', path: '/', secure });
}
