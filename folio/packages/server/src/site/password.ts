// Password-protected posts (PLAN 8.3 step 1, 14.3): the body is replaced by a form until the visitor's
// `folio_pp_<id>` cookie holds a valid HMAC for 10 days. The HMAC covers the stored hash, so a new password locks
// every visitor out again. The form posts back to the post's own URL with an anonymous form token.
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import type { Database } from 'better-sqlite3';
import type { Request, Response } from 'express';
import type { Translate } from '@folio/shared/i18n';
import { html, type SafeHtml } from '@folio/shared/render';
import { formToken, verifyFormToken } from '../auth/csrf.js';
import { verifyPassword } from '../auth/passwords.js';
import { parseCookies } from '../auth/sessions.js';
import type { PostRow } from '../content/rows.js';
import { siteSecret } from '../db/options.js';
import { cookieSecure } from '../runtime/context.js';
import { MINUTE, RateLimiter } from '../security/ratelimit.js';

export const PP_COOKIE_MS = 10 * 24 * 3600_000;
const MAX_PASSWORD = 1000;
const attempts = new RateLimiter({ windowMs: MINUTE, max: 10 });

export function ppCookieName(postId: number): string {
  return `folio_pp_${postId}`;
}

function formId(postId: number): string {
  return `post-password:${postId}`;
}

function mac(secret: Buffer, postId: number, passwordHash: string, expires: number): string {
  const fingerprint = createHash('sha256').update(passwordHash).digest('base64url');
  return createHmac('sha256', secret).update(`pp:${postId}:${expires}:${fingerprint}`).digest('base64url');
}

/** `<expires>.<hmac>` for a post and its current password hash. */
export function ppCookieValue(secret: Buffer, postId: number, passwordHash: string, now = Date.now()): string {
  const expires = now + PP_COOKIE_MS;
  return `${expires}.${mac(secret, postId, passwordHash, expires)}`;
}

/** True when the request's cookie unlocks the post (and its password has not changed since). */
export function isUnlocked(db: Database, req: Request, row: Pick<PostRow, 'id' | 'password_hash'>, now = Date.now()): boolean {
  if (row.password_hash === null) return true;
  const value = parseCookies(req.headers.cookie)[ppCookieName(row.id)];
  if (!value) return false;
  const dot = value.indexOf('.');
  const expires = Number(value.slice(0, dot));
  if (dot <= 0 || !Number.isInteger(expires) || expires <= now || expires > now + PP_COOKIE_MS + MINUTE) return false;
  const given = Buffer.from(value.slice(dot + 1));
  const wanted = Buffer.from(mac(siteSecret(db), row.id, row.password_hash, expires));
  return given.length === wanted.length && timingSafeEqual(given, wanted);
}

export type PasswordNotice = 'wrong' | 'expired' | null;

/** The form in place of a protected post's body; `action` is the post's own path. */
export function passwordFormHtml(db: Database, t: Translate, postId: number, action: string, notice: PasswordNotice): SafeHtml {
  const token = formToken(siteSecret(db), formId(postId));
  const error =
    notice === null ? '' : html`<p class="password-error" role="alert">${t(notice === 'wrong' ? 'password.wrong' : 'password.expired')}</p>`;
  return html`<form class="password-form" method="post" action="${action}">${error}<p class="password-text">${t('password.text')}</p><input type="hidden" name="form_token" value="${token}"><label>${t('password.label')} <input type="password" name="post_password" required autocomplete="current-password" maxlength="${MAX_PASSWORD}"></label><button type="submit">${t('password.submit')}</button></form>`;
}

/**
 * The form's POST: checks the token and the password, sets the cookie and answers 303 to the post. A wrong
 * password or an old form answers 303 with `?pp=wrong` or `?pp=expired`, which the page turns into a notice.
 */
export async function handlePasswordPost(db: Database, req: Request, res: Response, row: Pick<PostRow, 'id' | 'password_hash'>, path: string): Promise<void> {
  res.setHeader('Cache-Control', 'no-store');
  const body = (req.body ?? {}) as Record<string, unknown>;
  const back = (notice: PasswordNotice): void => {
    res.redirect(303, notice === null ? path : `${path}?pp=${notice}`);
  };
  if (row.password_hash === null) {
    back(null);
    return;
  }
  attempts.check(`${req.ip ?? ''}:${row.id}`);
  if (!verifyFormToken(siteSecret(db), formId(row.id), body['form_token'])) {
    back('expired');
    return;
  }
  const password = typeof body['post_password'] === 'string' ? body['post_password'] : '';
  if (password === '' || password.length > MAX_PASSWORD || !(await verifyPassword(password, row.password_hash))) {
    back('wrong');
    return;
  }
  res.cookie(ppCookieName(row.id), ppCookieValue(siteSecret(db), row.id, row.password_hash), {
    httpOnly: true,
    sameSite: 'lax',
    secure: cookieSecure(req, db),
    maxAge: PP_COOKIE_MS,
    path: '/',
  });
  back(null);
}

/** For tests: forget the attempt counts. */
export function resetPasswordAttempts(): void {
  attempts.reset();
}
