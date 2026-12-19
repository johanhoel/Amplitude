// The install wizard (PLAN 13.2): server-rendered, no JavaScript, two screens. The first takes the wizard language
// and the setup code; a right code sets a signed `folio_install` cookie for 1 h. The second takes the site, the
// administrator account and the starting point, then one transaction installs the site and the administrator is
// signed in. "Load demo posts" then adds the demo pages and posts of `folio demo`, with the demo Home as the front
// page. Starter sites and backups are shown but disabled until the phases that build them.
import { createHmac, timingSafeEqual } from 'node:crypto';
import type { Database } from 'better-sqlite3';
import express, { type Request, type Response, type Router } from 'express';
import nunjucks from 'nunjucks';
import { z } from 'zod';
import { EMAIL_RE } from '@folio/shared/fields';
import type { User } from '@folio/shared/hooks';
import { SHIPPED_LANGUAGES, SOURCE_LANGUAGE } from '@folio/shared/i18n';
import { LANGUAGES, findLanguage, matchAcceptLanguage, slugify } from '@folio/shared/lang';
import type { AppDeps } from '../app.js';
import { checkOrigin, formToken, requestOrigin, verifyFormToken } from '../auth/csrf.js';
import { LOGIN_RE, insertUser } from '../auth/invites.js';
import { hashPassword, passwordProblem, PASSWORD_MAX } from '../auth/passwords.js';
import { createSession, parseCookies, setSessionCookie } from '../auth/sessions.js';
import { checkSetupCode, clearSetupCode, readSetupCode } from '../auth/setup-code.js';
import { SETUP_POLICY, clearFailures, lockedUntil, recordFailure, setupKey } from '../auth/throttle.js';
import { getUserById, hasUsers } from '../auth/users.js';
import { setOption, siteSecret } from '../db/options.js';
import { translatorFor } from '../i18n/catalogs.js';
import { appPaths, dataPaths } from '../paths.js';
import { configuredPublicUrl } from '../runtime/context.js';
import { addDemoToSite, describeSeedError, loadDemoModule } from '../runtime/demo.js';
import { HttpError } from '../runtime/errors.js';
import { doAction } from '../runtime/hooks.js';
import { buildCsp } from '../security/csp.js';
import { noStore } from '../security/headers.js';

export const INSTALL_COOKIE = 'folio_install';
export const INSTALL_COOKIE_MS = 3600_000;

type Translate = (key: string, vars?: Record<string, string | number>) => string;

/** What the second screen submits, after validation. */
export interface InstallInput {
  /** The wizard language; it becomes `admin_language`. */
  wizardLang: string;
  siteTitle: string;
  tagline: string;
  /** The default content language. */
  language: string;
  timezone: string;
  noindex: boolean;
  login: string;
  email: string;
  displayName: string;
  password: string;
  /** The origin that becomes `site_url`: FOLIO_PUBLIC_URL, else the browser's origin. */
  siteUrl: string;
}

/** True once any user exists (13.2 step 7): the wizard is gone for good. */
export function isInstalled(db: Database): boolean {
  return hasUsers(db);
}

/** The zones the site step offers. Node's list leaves UTC out, and UTC is the default (TZ unset), so it goes first. */
function timeZones(): string[] {
  let zones: string[];
  try {
    zones = Intl.supportedValuesOf('timeZone');
  } catch (_e) {
    return ['UTC'];
  }
  return zones.includes('UTC') ? zones : ['UTC', ...zones];
}

export function isTimeZone(name: string): boolean {
  if (name === 'UTC') return true;
  try {
    new Intl.DateTimeFormat('en', { timeZone: name });
    return true;
  } catch (_e) {
    return false;
  }
}

/**
 * Step 6 of 13.2 for a blank site: options, the default language row, the administrator, "Uncategorized" and
 * `default_category`, in one transaction. Returns the new administrator. 409 `exists` when another request
 * installed the site first. The sample page and post come with the save pipeline (P1).
 */
export async function performInstall(db: Database, input: InstallInput, now = Date.now()): Promise<User> {
  const passwordHash = await hashPassword(input.password);
  const language = findLanguage(input.language);
  if (!language) throw new HttpError(422, 'validation_failed');
  const categoryName = translatorFor('admin', input.language)('install.default_category');

  const id = db.transaction(() => {
    if (hasUsers(db)) throw new HttpError(409, 'exists');
    const set = (name: string, value: unknown): void => setOption(db, name, value, { silent: true });
    set('site_url', input.siteUrl);
    set('site_title', input.siteTitle);
    set('site_tagline', input.tagline);
    set('admin_email', input.email);
    set('timezone', input.timezone);
    set('admin_language', input.wizardLang);
    set('default_language', language.code);
    set('search_engines_visible', !input.noindex);
    set('installed_at', now);
    db.prepare(
      'INSERT OR REPLACE INTO languages (code, locale, name, url_prefix, public, position) VALUES (?, ?, ?, ?, 1, 0)',
    ).run(language.code, language.locale, language.name, language.code);
    const userId = insertUser(db, {
      login: input.login,
      email: input.email,
      role: 'administrator',
      displayName: input.displayName || input.login,
      passwordHash,
      now,
    });
    const slug = slugify(categoryName, language.code) || 'uncategorized';
    const term = db
      .prepare("INSERT INTO terms (taxonomy, name, slug) VALUES ('category', ?, ?)")
      .run(categoryName, slug);
    set('default_category', Number(term.lastInsertRowid));
    return userId;
  })();

  const user = getUserById(db, id);
  if (!user) throw new Error('the administrator row is missing after install');
  await doAction('user.created', { user, by: null });
  return user;
}

// Cookie --------------------------------------------------------------------------------------------------------

function cookieSignature(secret: Buffer, expires: number, code: string): string {
  return createHmac('sha256', secret).update(`install:${expires}:${code}`).digest('base64url');
}

/** `<expires>.<hmac>`, bound to the current setup code, so a new code ends every open wizard. */
export function installCookieValue(secret: Buffer, code: string, now = Date.now()): string {
  const expires = now + INSTALL_COOKIE_MS;
  return `${expires}.${cookieSignature(secret, expires, code)}`;
}

export function verifyInstallCookie(secret: Buffer, code: string | null, value: string | undefined, now = Date.now()): boolean {
  if (!code || !value) return false;
  const dot = value.indexOf('.');
  if (dot <= 0) return false;
  const expires = Number(value.slice(0, dot));
  if (!Number.isInteger(expires) || expires <= now || expires - now > INSTALL_COOKIE_MS) return false;
  const given = Buffer.from(value.slice(dot + 1));
  const wanted = Buffer.from(cookieSignature(secret, expires, code));
  return given.length === wanted.length && timingSafeEqual(given, wanted);
}

// Validation ----------------------------------------------------------------------------------------------------

const siteSchema = z.object({
  siteTitle: z.string().trim().min(1).max(200),
  tagline: z.string().trim().max(300),
  language: z.string().refine((code) => findLanguage(code) !== undefined, { params: { code: 'invalid_option' } }),
  timezone: z.string().refine(isTimeZone, { params: { code: 'invalid_option' } }),
  noindex: z.boolean(),
  login: z.string().trim().min(1).refine((v) => LOGIN_RE.test(v), { params: { code: 'invalid_login' } }),
  email: z.string().trim().min(1).max(254).refine((v) => EMAIL_RE.test(v), { params: { code: 'invalid_email' } }),
  displayName: z.string().trim().max(100),
  password: z.string().min(1).max(PASSWORD_MAX),
});

type SiteValues = z.input<typeof siteSchema>;

function str(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function wizardLanguage(req: Request, given: unknown): string {
  const shipped: readonly string[] = SHIPPED_LANGUAGES;
  if (typeof given === 'string' && shipped.includes(given)) return given;
  return matchAcceptLanguage(req.get('accept-language'), shipped) ?? SOURCE_LANGUAGE;
}

/** The field labels of the second screen, for the error summary. */
function fieldLabel(tr: Translate, field: string): string {
  switch (field) {
    case 'siteTitle':
      return tr('install.field.site_title');
    case 'tagline':
      return tr('install.field.tagline');
    case 'language':
      return tr('install.field.content_language');
    case 'timezone':
      return tr('install.field.timezone');
    case 'login':
      return tr('install.field.login');
    case 'email':
      return tr('install.field.email');
    case 'displayName':
      return tr('install.field.display_name');
    case 'password':
      return tr('install.field.password');
    default:
      return field;
  }
}

/** The message for a validation key in the admin domain: the specific text when it exists, else the generic one. */
function validationText(tr: Translate, code: string, vars: Record<string, string | number> = {}): string {
  const key = `server.validation.${code}`;
  const text = tr(key, vars);
  return text === key ? tr('server.validation.invalid') : text;
}

// Router --------------------------------------------------------------------------------------------------------

interface RenderData {
  title: string;
  errors?: Record<string, string>;
  errorList?: Array<{ id: string; label: string; message: string }>;
  [name: string]: unknown;
}

/** The /install router (8.1 step 11). Mounted by app.ts; every route answers 404 once the site is installed. */
export function installRouter(deps: AppDeps): Router {
  const { db, config, log } = deps;
  const paths = dataPaths(config.dataDir);
  const env = new nunjucks.Environment(new nunjucks.FileSystemLoader(appPaths.installViews, { noCache: false }), {
    autoescape: true,
    throwOnUndefined: false,
  });
  const router = express.Router({ caseSensitive: true });

  // Closed once installed, before the body is read, so an installed site never parses a form here.
  router.use((_req, res, next) => {
    if (isInstalled(db)) {
      next(new HttpError(404, 'not_found'));
      return;
    }
    noStore(res);
    res.setHeader('Content-Security-Policy', buildCsp('install'));
    next();
  });
  router.use(express.urlencoded({ extended: false, limit: '64kb', parameterLimit: 50 }));

  const secure = (req: Request): boolean => req.secure || (configuredPublicUrl()?.startsWith('https:') ?? false);

  function render(res: Response, view: string, lang: string, data: RenderData, status = 200): void {
    const tr = translatorFor('admin', lang);
    const errors = data.errors ?? {};
    const html = env.render(view, { ...data, errors, errorList: data.errorList ?? [], lang, t: tr });
    res.status(status).type('html').send(html);
  }

  function renderCode(res: Response, lang: string, errors: Record<string, string> = {}, status = 200): void {
    const tr = translatorFor('admin', lang);
    render(
      res,
      'code.njk',
      lang,
      {
        title: tr('install.code.heading'),
        token: formToken(siteSecret(db), 'install-code'),
        wizardLanguages: SHIPPED_LANGUAGES.map((code) => ({ code, name: findLanguage(code)?.name ?? code })),
        errors,
      },
      status,
    );
  }

  function renderSite(
    res: Response,
    lang: string,
    values: Partial<SiteValues> & { demo?: boolean },
    errors: Record<string, string> = {},
    status = 200,
  ): void {
    const tr = translatorFor('admin', lang);
    const errorList = Object.entries(errors)
      .filter(([field]) => field !== 'form')
      .map(([field, message]) => ({ id: field, label: fieldLabel(tr, field), message }));
    render(
      res,
      'site.njk',
      lang,
      {
        title: tr('install.site.heading'),
        token: formToken(siteSecret(db), 'install-site'),
        values,
        contentLanguages: LANGUAGES.map((l) => ({ code: l.code, label: l.name === l.englishName ? l.name : `${l.name} (${l.englishName})` })),
        timezones: timeZones(),
        errors,
        errorList,
      },
      status,
    );
  }

  const currentCode = (): string | null => readSetupCode(db, paths.setupCodeFile);
  const hasWizardCookie = (req: Request): boolean =>
    verifyInstallCookie(siteSecret(db), currentCode(), parseCookies(req.headers.cookie)[INSTALL_COOKIE]);

  router.get('/', (req, res) => {
    const lang = wizardLanguage(req, req.query['lang']);
    if (hasWizardCookie(req)) {
      res.redirect(303, `/install/site?lang=${encodeURIComponent(lang)}`);
      return;
    }
    renderCode(res, lang);
  });

  router.post('/', (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const lang = wizardLanguage(req, body['lang']);
    const tr = translatorFor('admin', lang);
    const secret = siteSecret(db);
    if (checkOrigin(req, configuredPublicUrl())) {
      renderCode(res, lang, { form: tr('install.error.origin') }, 403);
      return;
    }
    if (!verifyFormToken(secret, 'install-code', body['_token'])) {
      renderCode(res, lang, { form: tr('install.error.form_expired') }, 400);
      return;
    }
    const ip = req.ip ?? 'unknown';
    const key = setupKey(ip);
    const locked = lockedUntil(db, key);
    if (locked) {
      const minutes = Math.max(1, Math.ceil((locked - Date.now()) / 60_000));
      renderCode(res, lang, { form: tr('install.error.locked', { minutes, count: minutes }) }, 429);
      return;
    }
    const code = currentCode();
    if (!checkSetupCode(str(body['code']), code) || code === null) {
      const lock = recordFailure(db, key, SETUP_POLICY);
      log.warn('wrong setup code', { area: 'install' });
      if (lock) {
        const minutes = Math.max(1, Math.ceil((lock - Date.now()) / 60_000));
        renderCode(res, lang, { form: tr('install.error.locked', { minutes, count: minutes }) }, 429);
      } else {
        renderCode(res, lang, { code: tr('install.error.code_wrong') }, 422);
      }
      return;
    }
    clearFailures(db, key);
    res.cookie(INSTALL_COOKIE, installCookieValue(secret, code), {
      httpOnly: true,
      sameSite: 'strict',
      path: '/install',
      secure: secure(req),
      maxAge: INSTALL_COOKIE_MS,
    });
    res.redirect(303, `/install/site?lang=${encodeURIComponent(lang)}`);
  });

  router.get('/site', (req, res) => {
    const lang = wizardLanguage(req, req.query['lang']);
    if (!hasWizardCookie(req)) {
      res.redirect(303, `/install?lang=${encodeURIComponent(lang)}`);
      return;
    }
    const contentLanguage = findLanguage(lang)?.code ?? SOURCE_LANGUAGE;
    const tz = isTimeZone(config.timezone) ? config.timezone : 'UTC';
    renderSite(res, lang, { siteTitle: '', tagline: '', language: contentLanguage, timezone: tz, noindex: false });
  });

  router.post('/site', async (req, res, next) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const lang = wizardLanguage(req, body['lang']);
      const tr = translatorFor('admin', lang);
      const values: SiteValues = {
        siteTitle: str(body['siteTitle']),
        tagline: str(body['tagline']),
        language: str(body['language']),
        timezone: str(body['timezone']),
        noindex: body['noindex'] === '1',
        login: str(body['login']),
        email: str(body['email']),
        displayName: str(body['displayName']),
        password: str(body['password']),
      };
      const demo = body['demo'] === '1';
      if (!hasWizardCookie(req)) {
        renderCode(res, lang, { form: tr('install.error.session_expired') }, 403);
        return;
      }
      if (checkOrigin(req, configuredPublicUrl())) {
        renderSite(res, lang, { ...values, demo }, { form: tr('install.error.origin') }, 403);
        return;
      }
      if (!verifyFormToken(siteSecret(db), 'install-site', body['_token'])) {
        renderSite(res, lang, { ...values, demo }, { form: tr('install.error.form_expired') }, 400);
        return;
      }
      const errors: Record<string, string> = {};
      const parsed = siteSchema.safeParse(values);
      if (!parsed.success) {
        for (const issue of parsed.error.issues) {
          const field = String(issue.path[0] ?? 'form');
          if (errors[field]) continue;
          if (issue.code === 'custom') {
            const code = typeof issue.params?.['code'] === 'string' ? issue.params['code'] : 'invalid';
            errors[field] = validationText(tr, code);
          } else if (issue.code === 'too_small') {
            errors[field] = validationText(tr, 'required');
          } else if (issue.code === 'too_big') {
            const maximum = Number(issue.maximum);
            errors[field] = validationText(tr, 'too_long', { maximum, count: maximum });
          } else {
            errors[field] = validationText(tr, 'invalid');
          }
        }
      }
      const problem = values.password === '' ? null : passwordProblem(values.password);
      // i18n-keys: server.validation.password_too_short server.validation.password_too_long server.validation.password_too_common
      if (problem && !errors['password']) errors['password'] = validationText(tr, `password_${problem}`);
      if (!parsed.success || Object.keys(errors).length > 0) {
        renderSite(res, lang, { ...values, password: '', demo }, errors, 422);
        return;
      }
      const data = parsed.data;
      const origin = configuredPublicUrl() ?? requestOrigin(req) ?? '';
      let user: User;
      try {
        user = await performInstall(db, {
          wizardLang: lang,
          siteTitle: data.siteTitle,
          tagline: data.tagline,
          language: data.language,
          timezone: data.timezone,
          noindex: data.noindex,
          login: data.login,
          email: data.email,
          displayName: data.displayName,
          password: data.password,
          siteUrl: origin.replace(/\/+$/, ''),
        });
      } catch (err) {
        if (err instanceof HttpError && err.code === 'exists') {
          next(new HttpError(404, 'not_found'));
          return;
        }
        throw err;
      }
      clearSetupCode(paths.setupCodeFile);
      log.info('Folio is installed', { area: 'install', userId: user.id });
      if (demo) {
        // The site is installed either way: a failed demo seed is logged, and `folio demo` can add it later. The
        // site is new, so addDemoToSite makes the demo Home the front page and Journal the posts page: without
        // them nothing on the site links to the demo pages.
        try {
          await addDemoToSite({ db, config, log: log.child({ area: 'demo' }) }, () => loadDemoModule());
        } catch (err) {
          log.error(`The demo posts could not be added: ${describeSeedError(err)}. Run folio demo to try again.`, { area: 'install' });
        }
      }
      const cookieSecure = origin.startsWith('https:') || req.secure;
      const session = createSession(db, user.id, {
        remember: false,
        sessionDays: config.sessionDays,
        ip: req.ip ?? null,
        userAgent: req.get('user-agent') ?? null,
      });
      db.prepare('UPDATE users SET last_login_at = ? WHERE id = ?').run(Date.now(), user.id);
      setSessionCookie(res, session, cookieSecure);
      res.clearCookie(INSTALL_COOKIE, { httpOnly: true, sameSite: 'strict', path: '/install', secure: secure(req) });
      await doAction('auth.login', { user, ip: req.ip ?? '', method: 'password' });
      res.redirect(303, '/admin/');
    } catch (err) {
      next(err);
    }
  });

  return router;
}
