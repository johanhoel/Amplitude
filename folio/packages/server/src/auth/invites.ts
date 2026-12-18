// Creating users and invites (PLAN 3.5, 14.3, D70). One function for the admin route, the invite route, the CLI,
// the install wizard and WXR import (authors with no password and no mail).
import type { Database } from 'better-sqlite3';
import { z } from 'zod';
import { isRole, type Role } from '@folio/shared/caps';
import { EMAIL_RE } from '@folio/shared/fields';
import type { User } from '@folio/shared/hooks';
import { slugify } from '@folio/shared/lang';
import { getOption } from '../db/options.js';
import { HttpError, parseWith, type ErrorDetail } from '../runtime/errors.js';
import { doAction } from '../runtime/hooks.js';
import { activeTransport, sendCoreMail } from '../runtime/mail.js';
import { runtimeDb, siteUrl } from '../runtime/context.js';
import { hashPassword, passwordProblem } from './passwords.js';
import { createToken, tokenLink } from './reset.js';
import { getUserById, userRef } from './users.js';

export const LOGIN_RE = /^[A-Za-z0-9][A-Za-z0-9._@-]{0,59}$/;

export interface CreateUserInput {
  login: string;
  email: string;
  role: Role;
  displayName?: string;
  /** Null or absent: no password yet (an invite, or an imported author). */
  password?: string | null;
}

export interface CreateUserOptions {
  /** Make an invite token when there is no password. Default: true when there is no password. */
  invite?: boolean;
  /** Mail the invite (or, with a password, the new-user mail). Default true. */
  mail?: boolean;
}

const inputSchema = z.object({
  login: z.string().trim().min(1).refine((v) => LOGIN_RE.test(v), { params: { code: 'invalid_login' } }),
  email: z.string().trim().min(1).max(254).refine((v) => EMAIL_RE.test(v), { params: { code: 'invalid_email' } }),
  role: z.string().refine(isRole, { params: { code: 'invalid_option' } }),
  displayName: z.string().trim().max(100).optional(),
  password: z.string().nullable().optional(),
});

/** 422 details for a password that breaks the rules of 14.3, or none. */
export function passwordDetails(password: string, path = 'password'): ErrorDetail[] {
  const problem = passwordProblem(password);
  // i18n-keys: server.validation.password_too_short server.validation.password_too_long server.validation.password_too_common
  return problem ? [{ path, key: `server.validation.password_${problem}` }] : [];
}

/** A nicename (`/author/<nicename>/`) from the login, unique among users: `ada`, `ada-2`, ... */
export function uniqueNicename(db: Database, login: string): string {
  const base = slugify(login).slice(0, 50) || 'user';
  const exists = db.prepare('SELECT 1 FROM users WHERE nicename = ?');
  if (!exists.get(base)) return base;
  for (let n = 2; ; n++) {
    const candidate = `${base}-${n}`;
    if (!exists.get(candidate)) return candidate;
  }
}

export interface InsertUserRow {
  login: string;
  email: string;
  role: Role;
  displayName: string;
  passwordHash: string | null;
  invitedAt?: number | null;
  locale?: string | null;
  now?: number;
}

/**
 * Inserts the row and returns the new id. Synchronous, so the install wizard can run it in its transaction.
 * Throws 409 `exists` when the login or email is taken.
 */
export function insertUser(db: Database, row: InsertUserRow): number {
  const taken = db.prepare('SELECT 1 FROM users WHERE login = ? OR email = ?').get(row.login, row.email);
  if (taken) throw new HttpError(409, 'exists');
  const now = row.now ?? Date.now();
  const info = db
    .prepare(
      `INSERT INTO users (login, email, password_hash, display_name, nicename, role, locale, invited_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      row.login,
      row.email,
      row.passwordHash,
      row.displayName,
      uniqueNicename(db, row.login),
      row.role,
      row.locale ?? null,
      row.invitedAt ?? null,
      now,
    );
  return Number(info.lastInsertRowid);
}

/**
 * Creates a user (3.5). Without a password and with `invite`, an invite token valid `invite_days` is made and
 * mailed when a transport is active; otherwise the link comes back in `link`. Fires `user.created` and, for an
 * invite, `user.invited`.
 */
export async function createUser(
  input: CreateUserInput,
  by: User | null,
  opts: CreateUserOptions = {},
): Promise<{ user: User; link?: string }> {
  const db = runtimeDb();
  const parsed = parseWith(inputSchema, input);
  const password = parsed.password ?? null;
  if (password !== null) {
    const details = passwordDetails(password);
    if (details.length > 0) throw new HttpError(422, 'validation_failed', undefined, {}, { details });
  }
  const invite = opts.invite ?? password === null;
  const mail = opts.mail ?? true;
  const passwordHash = password !== null ? await hashPassword(password) : null;
  const now = Date.now();
  const id = insertUser(db, {
    login: parsed.login,
    email: parsed.email,
    role: parsed.role as Role,
    displayName: parsed.displayName || parsed.login,
    passwordHash,
    invitedAt: password === null && invite ? now : null,
    now,
  });
  const user = getUserById(db, id);
  if (!user) throw new Error('the new user row is missing');
  const byRef = by ? userRef(by) : null;
  await doAction('user.created', { user, by: byRef });

  if (password === null && invite) {
    const days = Math.min(30, Math.max(1, Number(getOption<number>(db, 'invite_days')) || 7));
    const { token } = createToken(db, user.id, 'invite', { createdBy: by?.id ?? null, ttlMs: days * 24 * 3600_000 });
    const link = tokenLink(siteUrl(db) ?? '', 'invite', token);
    await doAction('user.invited', { user, by: byRef });
    if (mail && activeTransport()) {
      const sent = await sendCoreMail('invite', user, { link, days: String(days) });
      if (sent.status === 'sent') return { user };
    }
    return { user, link };
  }
  if (password !== null && mail && activeTransport()) {
    await sendCoreMail('new_user', user, { loginUrl: `${siteUrl(db) ?? ''}/admin/login` });
  }
  return { user };
}
