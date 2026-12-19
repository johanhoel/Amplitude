import type { Request, Response } from 'express';
import { afterEach, describe, expect, it } from 'vitest';
import {
  adminLanguage,
  adminLanguages,
  requestLanguage,
  sessionUser,
} from '../../src/i18n/admin-language.js';
import { initI18n } from '../../src/i18n/catalogs.js';
import { makeDb, makeEmptyDb, makeTree, memoryLogger, SAMPLE_TREE, setOption } from './helpers.js';

function request(acceptLanguage?: string): Request {
  return {
    get: (name: string) => (name.toLowerCase() === 'accept-language' ? acceptLanguage : undefined),
  } as unknown as Request;
}

function response(user: unknown): Response {
  return { locals: user === undefined ? {} : { user } } as unknown as Response;
}

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
});

describe('admin languages', () => {
  it('are the five shipped languages, then the ui_languages rows', () => {
    const db = makeDb();
    expect(adminLanguages(db)).toEqual(['en', 'sv', 'nb', 'da', 'fi']);
    db.prepare('INSERT INTO ui_languages (code, added_at) VALUES (?, ?)').run('de', 2);
    db.prepare('INSERT INTO ui_languages (code, added_at) VALUES (?, ?)').run('is', 1);
    db.prepare('INSERT INTO ui_languages (code, added_at) VALUES (?, ?)').run('sv', 3);
    db.prepare('INSERT INTO ui_languages (code, added_at) VALUES (?, ?)').run('Not a code', 4);
    expect(adminLanguages(db)).toEqual(['en', 'sv', 'nb', 'da', 'fi', 'is', 'de']);
  });

  it('are the shipped five when the tables do not exist yet', () => {
    expect(adminLanguages(makeEmptyDb())).toEqual(['en', 'sv', 'nb', 'da', 'fi']);
    expect(adminLanguages(null)).toEqual(['en', 'sv', 'nb', 'da', 'fi']);
  });
});

describe('adminLanguage (PLAN 11.1)', () => {
  it('is users.locale, else the option admin_language, else en', () => {
    const db = makeDb();
    expect(adminLanguage({ locale: 'sv' }, db)).toBe('sv');
    expect(adminLanguage({ locale: null }, db)).toBe('en');
    expect(adminLanguage(null, db)).toBe('en');
    setOption(db, 'admin_language', 'fi');
    expect(adminLanguage({ locale: null }, db)).toBe('fi');
    expect(adminLanguage(null, db)).toBe('fi');
    expect(adminLanguage({ locale: 'nb' }, db)).toBe('nb');
  });

  it('skips a locale or an option that is not an admin language', () => {
    const db = makeDb();
    setOption(db, 'admin_language', 'da');
    expect(adminLanguage({ locale: 'de' }, db)).toBe('da');
    db.prepare('INSERT INTO ui_languages (code, added_at) VALUES (?, ?)').run('de', 1);
    expect(adminLanguage({ locale: 'de' }, db)).toBe('de');
    setOption(db, 'admin_language', 'xx');
    expect(adminLanguage({ locale: null }, db)).toBe('en');
    db.prepare("UPDATE options SET value = 'not json' WHERE name = 'admin_language'").run();
    expect(adminLanguage({ locale: null }, db)).toBe('en');
  });

  it('reads the database of the loaded catalog set when none is given', () => {
    const { root, cleanup } = makeTree(SAMPLE_TREE);
    cleanups.push(cleanup);
    const db = makeDb();
    setOption(db, 'admin_language', 'sv');
    initI18n({ db, localesDir: `${root}/locales`, extensionRoots: [], log: memoryLogger() });
    expect(adminLanguage(null)).toBe('sv');
    expect(requestLanguage(request())).toBe('sv');
  });
});

describe('requestLanguage (PLAN 7.1)', () => {
  it('uses the signed-in user over Accept-Language', () => {
    const db = makeDb();
    expect(requestLanguage(request('sv-SE,sv;q=0.9'), { locale: 'fi' }, db)).toBe('fi');
    expect(requestLanguage(request('sv-SE,sv;q=0.9'), { locale: null }, db)).toBe('en');
  });

  it('matches Accept-Language against the admin languages without a session', () => {
    const db = makeDb();
    expect(requestLanguage(request('sv-SE,sv;q=0.9,en;q=0.5'), null, db)).toBe('sv');
    expect(requestLanguage(request('de-AT,nb;q=0.4'), null, db)).toBe('nb');
    expect(requestLanguage(request('ja'), null, db)).toBe('en');
    setOption(db, 'admin_language', 'da');
    expect(requestLanguage(request('ja'), null, db)).toBe('da');
    expect(requestLanguage(request(), null, db)).toBe('da');
  });
});

describe('sessionUser', () => {
  it('reads the locale of res.locals.user', () => {
    expect(sessionUser(response({ id: 1, locale: 'sv' }))).toEqual({ locale: 'sv' });
    expect(sessionUser(response({ id: 1, locale: null }))).toEqual({ locale: null });
    expect(sessionUser(response(undefined))).toBeNull();
    expect(sessionUser(response({ id: 1 }))).toBeNull();
    expect(sessionUser(response({ locale: 3 }))).toBeNull();
    expect(sessionUser(undefined)).toBeNull();
  });
});
