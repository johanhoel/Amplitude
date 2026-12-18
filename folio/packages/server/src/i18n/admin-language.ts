// The admin language (PLAN 11.1, 7.1): the language of the admin UI, API error messages and core mails.
// A user's `users.locale`, else the option `admin_language`, else English. Without a session, a request's
// Accept-Language picks among the admin languages first.
import type { Database } from 'better-sqlite3';
import type { Request, Response } from 'express';
import { SHIPPED_LANGUAGES, SOURCE_LANGUAGE } from '@folio/shared/i18n';
import { isLanguageCode, matchAcceptLanguage } from '@folio/shared/lang';
import { getI18n } from './catalogs.js';

/** What the language lookup needs from a user: the `users.locale` column (`User.locale`, 7.3). */
export interface LanguageUser {
  locale: string | null;
}

function tableExists(db: Database, name: string): boolean {
  return db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name) !== undefined;
}

function dbOf(db: Database | null | undefined): Database | null {
  return db === undefined ? getI18n().db : db;
}

/**
 * The admin languages: the five shipped ones, then the rows of `ui_languages` (Translations > Add language),
 * each once.
 */
export function adminLanguages(db?: Database | null): string[] {
  const languages: string[] = [...SHIPPED_LANGUAGES];
  const source = dbOf(db);
  if (source && tableExists(source, 'ui_languages')) {
    const rows = source.prepare('SELECT code FROM ui_languages ORDER BY added_at, code').all() as { code: unknown }[];
    for (const { code } of rows) {
      if (typeof code === 'string' && isLanguageCode(code) && !languages.includes(code)) languages.push(code);
    }
  }
  return languages;
}

/** The option `admin_language` when it names an admin language, else null. */
function siteAdminLanguage(db: Database | null, available: readonly string[]): string | null {
  if (!db || !tableExists(db, 'options')) return null;
  const row = db.prepare("SELECT value FROM options WHERE name = 'admin_language'").get() as
    | { value: string }
    | undefined;
  if (!row) return null;
  let value: unknown;
  try {
    value = JSON.parse(row.value);
  } catch (_e) {
    return null;
  }
  return typeof value === 'string' && available.includes(value) ? value : null;
}

/**
 * A user's admin language: `users.locale` when it is an admin language, else the option `admin_language`, else
 * `en`. With no user (a mail to an address, a request without a session) it is the option, else `en`.
 */
export function adminLanguage(user: LanguageUser | null | undefined, db?: Database | null): string {
  const source = dbOf(db);
  const available = adminLanguages(source);
  if (user?.locale && available.includes(user.locale)) return user.locale;
  return siteAdminLanguage(source, available) ?? SOURCE_LANGUAGE;
}

/**
 * The signed-in user the session middleware put on `res.locals.user`, or null. Only `locale` is read, so any
 * object with a string or null `locale` counts.
 */
export function sessionUser(res: Response | undefined): LanguageUser | null {
  const user: unknown = res?.locals['user'];
  if (typeof user !== 'object' || user === null || !('locale' in user)) return null;
  const locale: unknown = user.locale;
  return typeof locale === 'string' || locale === null ? { locale } : null;
}

/**
 * The admin language for a request (7.1): the signed-in user's admin language; without a session, the best
 * Accept-Language match among the admin languages, else the option `admin_language`, else `en`. Routes pass
 * `sessionUser(res)`.
 */
export function requestLanguage(req: Request, user?: LanguageUser | null, db?: Database | null): string {
  if (user) return adminLanguage(user, db);
  const source = dbOf(db);
  return matchAcceptLanguage(req.get('accept-language'), adminLanguages(source)) ?? adminLanguage(null, source);
}
