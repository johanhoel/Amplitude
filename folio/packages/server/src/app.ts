// The Express app and its request pipeline (PLAN 8.1). Steps that later phases fill (plugin middleware, the
// language prefix and plugin public routes) keep their place here with what the phases so far can do.
import { randomBytes } from 'node:crypto';
import { accessSync, constants, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { Database } from 'better-sqlite3';
import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import { VALIDATION_CODES, issueCode, zodIssueMessage } from '@folio/shared/fields';
import { setHtmlSanitizer } from '@folio/shared/blocks';
import type { RequestArea, User } from '@folio/shared/hooks';
import type { BlockRegistry } from '@folio/shared/registry';
import { registerApi } from './api/index.js';
import { authenticateBasic } from './auth/basic.js';
import { checkCsrf, checkOrigin, isStateChanging } from './auth/csrf.js';
import { loadSession, readSessionCookie, type Session } from './auth/sessions.js';
import { can, hasUsers } from './auth/users.js';
import type { Config } from './config.js';
import { getOption } from './db/options.js';
import { runMiddleware } from './extensions/middleware.js';
import { requestLanguage, sessionUser } from './i18n/admin-language.js';
import { translatorFor } from './i18n/catalogs.js';
import { INSTALL_CSS, INSTALL_CSS_ETAG } from './install/assets.js';
import { installRouter } from './install/wizard.js';
import { redactPath, redactReferrer, type Logger } from './log.js';
import { serveUploads } from './media/serve.js';
import { resolveLanguage, type ResolvedLanguage } from './multilingual/resolve-language.js';
import { appPaths, dataPaths } from './paths.js';
import { registerPrivacyPages } from './privacy/public.js';
import { cookieSecure, httpsSite, setRuntimeContext, siteUrl } from './runtime/context.js';
import { HttpError, type ErrorDetail } from './runtime/errors.js';
import { doAction } from './runtime/hooks.js';
import { buildCsp } from './security/csp.js';
import { applyBaseHeaders, noStore } from './security/headers.js';
import { sanitize } from './security/sanitize.js';
import { siteRouter } from './site/router.js';
import { serveThemeCss } from './themes/tokens.js';

export { HttpError } from './runtime/errors.js';

/** What app.ts passes to every register(router, deps) in api/ and to the site router (PLAN 3.5). */
export interface AppDeps {
  db: Database;
  config: Config;
  log: Logger;
  registry: BlockRegistry;
}

/** What the pipeline keeps on `res.locals` for the steps and routes after it. */
export interface FolioLocals {
  requestId: string;
  startedAt: number;
  area: RequestArea;
  /** The content language of a site or plugin-public request (step 4); null elsewhere. */
  lang: string | null;
  /** The language prefix of a site or plugin-public path (11.8); null elsewhere. */
  language: ResolvedLanguage | null;
  user: User | null;
  session: Session | null;
  /** True when the request authenticated with an application password (7.1). */
  basicAuth: boolean;
}

type Translate = (key: string, vars?: Record<string, string | number>) => string;

/** Routes that run before a session exists: checked by Origin alone (7.1). */
const ORIGIN_ONLY = new Set(['/auth/login', '/auth/challenge', '/auth/register', '/auth/lost-password', '/auth/reset']);

const ID_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;

/** The area of a path (8.1 step 4). */
export function detectArea(path: string): RequestArea {
  if (path === '/api' || path.startsWith('/api/')) return 'api';
  if (path.startsWith('/admin/assets/')) return 'static';
  if (path === '/admin' || path.startsWith('/admin/')) return 'admin';
  if (path === '/install' || path.startsWith('/install/')) return 'install';
  if (path.startsWith('/_folio/privacy/')) return 'site';
  if (path.startsWith('/_folio/')) return 'static';
  if (path.startsWith('/preview/')) return 'preview';
  if (path.startsWith('/uploads/')) return 'uploads';
  if (/^\/(themes|plugins)\/[^/]+\/(assets|admin)\//.test(path)) return 'static';
  if (/^\/([a-z0-9-]+\/)?x\/[^/]+/.test(path)) return 'plugin-public';
  return 'site';
}

export { redactPath };

function locals(res: Response): FolioLocals {
  return res.locals as FolioLocals;
}

/** The message for a zod issue; custom codes outside VALIDATION_CODES use their own key when it exists. */
function issueText(issue: NonNullable<ErrorDetail['issue']>, tr: Translate): string {
  const { code, vars } = issueCode(issue);
  // i18n-keys: server.validation.invalid_thumbnail server.validation.thumbnail_too_big
  if (!(VALIDATION_CODES as readonly string[]).includes(code)) {
    const key = `server.validation.${code}`;
    const text = tr(key, vars);
    if (text !== key) return text;
  }
  return zodIssueMessage(issue, tr);
}

/** A key in a plugin's domain, or literal text after '=' (7.2, 9.6). */
function pluginText(domain: string | null, lang: string, message: string, vars: Record<string, string | number>): string {
  if (message.startsWith('=')) return message.slice(1);
  return translatorFor(domain ?? 'admin', lang)(message, vars);
}

function messageVars(value: unknown): Record<string, string | number> {
  const out: Record<string, string | number> = {};
  if (typeof value !== 'object' || value === null) return out;
  for (const [k, v] of Object.entries(value)) if (typeof v === 'string' || typeof v === 'number') out[k] = v;
  return out;
}

interface ErrorBody {
  status: number;
  code: string;
  message: string;
  details: Array<{ path?: string; message: string; blockId?: string; [field: string]: unknown }>;
  headers: Record<string, string>;
}

/** Turns anything thrown into the error shape of 7.2, translated into `lang`. */
function describeError(err: unknown, lang: string, pluginDomain: string | null): ErrorBody & { log: boolean } {
  const tr = translatorFor('admin', lang);
  // The codes of 7.2 and not_implemented; a code without a key gets the text of `internal`.
  // i18n-keys: server.errors.bad_request server.errors.invalid_json server.errors.unauthenticated
  // i18n-keys: server.errors.login_failed server.errors.challenge_failed server.errors.invalid_app_password
  // i18n-keys: server.errors.forbidden server.errors.csrf_failed server.errors.origin_mismatch
  // i18n-keys: server.errors.file_mods_disabled server.errors.password_confirmation_required
  // i18n-keys: server.errors.session_required server.errors.not_found server.errors.conflict server.errors.exists
  // i18n-keys: server.errors.in_use server.errors.token_used server.errors.update_running server.errors.not_editable
  // i18n-keys: server.errors.last_admin server.errors.token_expired server.errors.payload_too_large
  // i18n-keys: server.errors.unsupported_media_type server.errors.validation_failed
  // i18n-keys: server.errors.embed_provider_not_allowed server.errors.link_not_allowed server.errors.image_too_large
  // i18n-keys: server.errors.locked server.errors.rate_limited server.errors.internal server.errors.plugin_error
  // i18n-keys: server.errors.not_installed server.errors.maintenance server.errors.insufficient_storage
  // i18n-keys: server.errors.not_implemented
  const serverMessage = (code: string, vars: Record<string, string | number> = {}): string => {
    const key = `server.errors.${code}`;
    const text = tr(key, vars);
    return text === key ? tr('server.errors.internal') : text;
  };
  if (err instanceof HttpError) {
    const details = err.details.map((d) => ({
      path: d.path,
      message: d.issue ? issueText(d.issue, tr) : tr(d.key ?? 'server.validation.invalid', d.vars ?? {}),
      ...(d.blockId ? { blockId: d.blockId } : {}),
      ...Object.fromEntries(Object.entries(d.extra ?? {}).filter(([name]) => !['path', 'message', 'blockId'].includes(name))),
    }));
    return { status: err.status, code: err.code, message: serverMessage(err.code, err.vars), details, headers: err.headers, log: err.status >= 500 && err.code === 'internal' };
  }
  if (err instanceof Error && err.name === 'ValidationError' && (err as { status?: unknown }).status === 422) {
    const e = err as Error & { path?: unknown; vars?: unknown };
    const message = pluginText(pluginDomain, lang, err.message, messageVars(e.vars));
    const details = [{ ...(typeof e.path === 'string' ? { path: e.path } : {}), message }];
    return { status: 422, code: 'validation_failed', message: serverMessage('validation_failed'), details, headers: {}, log: false };
  }
  if (err instanceof Error) {
    const e = err as Error & { status?: unknown; code?: unknown; messageKey?: unknown; vars?: unknown; type?: unknown };
    if (e.type === 'entity.parse.failed') return { status: 400, code: 'invalid_json', message: serverMessage('invalid_json'), details: [], headers: {}, log: false };
    if (e.type === 'entity.too.large') return { status: 413, code: 'payload_too_large', message: serverMessage('payload_too_large'), details: [], headers: {}, log: false };
    if (e.type === 'encoding.unsupported' || e.type === 'charset.unsupported') {
      return { status: 415, code: 'unsupported_media_type', message: serverMessage('unsupported_media_type'), details: [], headers: {}, log: false };
    }
    if (typeof e.status === 'number' && Number.isInteger(e.status) && e.status >= 400 && e.status <= 599 && typeof e.code === 'string' && err.name === 'HttpError') {
      const vars = messageVars(e.vars);
      const message = typeof e.messageKey === 'string' ? pluginText(pluginDomain, lang, e.messageKey, vars) : serverMessage(e.code, vars);
      return { status: e.status, code: e.code, message, details: [], headers: {}, log: false };
    }
    // Other 4xx errors of Express middleware (http-errors from serve-static and body-parser): a missing static file,
    // a path outside its folder, too many form fields. They are the client's doing, so no stack in the error log.
    const status = typeof e.status === 'number' ? e.status : (err as { statusCode?: unknown }).statusCode;
    if (typeof status === 'number' && Number.isInteger(status) && status >= 400 && status <= 499) {
      const known: Record<number, string> = { 403: 'forbidden', 404: 'not_found', 413: 'payload_too_large', 415: 'unsupported_media_type' };
      const code = known[status] ?? 'bad_request';
      return { status: known[status] ? status : 400, code, message: serverMessage(code), details: [], headers: {}, log: false };
    }
  }
  return { status: 500, code: 'internal', message: serverMessage('internal'), details: [], headers: {}, log: true };
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

/** A plain page for errors outside the API: the status, the message and the request id (8.1 step 13). */
function errorPage(lang: string, status: number, message: string, requestId: string): string {
  const tr = translatorFor('admin', lang);
  return `<!doctype html>
<html lang="${escapeHtml(lang)}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex"><title>${status}</title></head>
<body><main><h1>${status}</h1><p>${escapeHtml(message)}</p><p><small>${escapeHtml(tr('server.request_id', { id: requestId }))}</small></p></main></body></html>`;
}

/** Serves `<root>/<id>/<sub>/<file>` for theme and plugin assets; ids and paths are checked, dotfiles refused. */
function extensionAssets(roots: readonly string[], sub: string): express.RequestHandler {
  return (req, res, next) => {
    const id = String(req.params['id'] ?? '');
    const splat = req.params['splat'] as unknown;
    const rel = Array.isArray(splat) ? splat.join('/') : String(splat ?? '');
    if (!ID_RE.test(id) || rel === '' || rel.split('/').some((part) => part === '' || part === '..' || part.startsWith('.'))) {
      next(new HttpError(404, 'not_found'));
      return;
    }
    const tryRoot = (i: number): void => {
      const root = roots[i];
      if (root === undefined) {
        next(new HttpError(404, 'not_found'));
        return;
      }
      res.sendFile(rel, { root: join(root, id, sub), dotfiles: 'deny', maxAge: '1h' }, (err) => {
        if (err) {
          if (res.headersSent) return;
          tryRoot(i + 1);
        }
      });
    };
    tryRoot(0);
  };
}

/** The admin's index.html, re-read when the file changes (a rebuild during development). */
function adminIndex(): () => string | null {
  let cached: { mtime: number; html: string } | null = null;
  const file = join(appPaths.adminDist, 'index.html');
  return () => {
    try {
      const mtime = statSync(file).mtimeMs;
      if (!cached || cached.mtime !== mtime) cached = { mtime, html: readFileSync(file, 'utf8') };
      return cached.html;
    } catch (_e) {
      return null;
    }
  };
}

function colorScheme(db: Database, user: User | null): 'system' | 'light' | 'dark' {
  if (!user) return 'system';
  const row = db.prepare("SELECT value FROM user_meta WHERE user_id = ? AND key = 'admin_color_scheme'").get(user.id) as
    | { value: string }
    | undefined;
  if (!row) return 'system';
  try {
    const value: unknown = JSON.parse(row.value);
    return value === 'light' || value === 'dark' ? value : 'system';
  } catch (_e) {
    return 'system';
  }
}

export function createApp(deps: AppDeps): Express {
  const { config, db, log } = deps;
  setRuntimeContext({ db, publicUrl: config.publicUrl });
  // core/html blocks of users without unfiltered_html render through the server's sanitizer (4.8); without one
  // they render nothing.
  setHtmlSanitizer((markup) => sanitize(markup, 'post'));
  const data = dataPaths(config.dataDir);
  // Built first: it sets the site context and loads the themes, which theme.css (step 2) needs.
  const site = siteRouter(deps);
  const app = express();
  // Paths match by exact case, as detectArea and the HTTPS rule read them: /API/v1 or /Admin must not reach the API
  // or the admin past those checks (14.3). Every Router here sets caseSensitive too; routers do not inherit it.
  app.set('case sensitive routing', true);
  app.disable('x-powered-by');
  app.set('trust proxy', config.trustProxy);
  app.set('etag', 'weak');

  // Installed is checked per request until it becomes true; after that it stays true for the process.
  let installed = false;
  const isInstalled = (): boolean => (installed ||= hasUsers(db));
  const lang = (req: Request, res: Response): string => requestLanguage(req, sessionUser(res), db);

  // 1. Request id, timer, request.finished and the request log.
  app.use((req, res, next) => {
    const l = locals(res);
    const path = redactPath(req.path);
    l.requestId = `r_${randomBytes(4).toString('hex')}`;
    l.startedAt = Date.now();
    l.area = detectArea(req.path);
    l.lang = null;
    l.language = null;
    l.user = null;
    l.session = null;
    l.basicAuth = false;
    res.setHeader('X-Request-Id', l.requestId);
    applyBaseHeaders(res, { hsts: config.hsts && req.secure });
    res.on('finish', () => {
      const durationMs = Date.now() - l.startedAt;
      const servedBy = typeof res.locals['folioServedBy'] === 'string' ? res.locals['folioServedBy'] : 'core';
      const quiet = l.area === 'static' || path === '/healthz';
      const entry = { reqId: l.requestId, area: l.area, method: req.method, path, status: res.statusCode, durationMs, servedBy };
      if (quiet) log.debug('request', entry);
      else log.info('request', entry);
      void doAction('request.finished', {
        area: l.area,
        method: req.method,
        path,
        status: res.statusCode,
        lang: l.lang,
        userId: l.user?.id ?? null,
        ip: req.ip ?? '',
        userAgent: req.get('user-agent') ?? '',
        referrer: redactReferrer(req.get('referer') ?? ''),
        durationMs,
        contentType: String(res.getHeader('content-type') ?? ''),
        servedBy,
      });
    });
    next();
  });

  // 2. Static files that are the same for every visitor.
  app.get('/_folio/install.css', (req, res) => {
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('ETag', INSTALL_CSS_ETAG);
    if (req.get('if-none-match') === INSTALL_CSS_ETAG) {
      res.status(304).end();
      return;
    }
    res.type('text/css').send(INSTALL_CSS);
  });
  app.get('/_folio/theme.css', serveThemeCss(db));
  app.get('/_folio/blocks.css', (_req, res, next) => {
    res.sendFile('blocks.css', { root: appPaths.sharedCss, maxAge: '1h' }, (err) => {
      if (err && !res.headersSent) next(new HttpError(404, 'not_found'));
    });
  });
  app.use('/_folio', express.static(appPaths.serverStatic, { dotfiles: 'deny', maxAge: '1h', index: false, fallthrough: true }));
  app.use('/admin/assets', express.static(join(appPaths.adminDist, 'assets'), { immutable: true, maxAge: '1y', index: false, fallthrough: false }));
  app.get('/themes/:id/assets/*splat', extensionAssets([appPaths.themes, data.themes], 'assets'));
  app.get('/plugins/:id/assets/*splat', extensionAssets([appPaths.plugins, data.plugins], 'assets'));
  app.get('/plugins/:id/admin/*splat', extensionAssets([appPaths.plugins, data.plugins], 'admin'));

  // 3. Liveness (13.9), then the HTTPS rule (7.1, 14.3).
  app.get('/healthz', (_req, res) => {
    noStore(res);
    try {
      db.prepare('SELECT 1').get();
      accessSync(config.dataDir, constants.W_OK);
    } catch (_e) {
      res.status(503).json({ status: 'error', check: 'database or data directory' });
      return;
    }
    const schema = Number(db.pragma('user_version', { simple: true }));
    res.json({ status: 'ok', version: config.version, commit: config.commit, schema });
  });
  let warnedPlainHttp = false;
  app.use((req, res, next) => {
    if (req.secure || !httpsSite(db)) {
      next();
      return;
    }
    if (!warnedPlainHttp) {
      warnedPlainHttp = true;
      log.warn('The public URL is https, but a request arrived over plain http. Check FOLIO_TRUST_PROXY (15.4).');
    }
    if (/^\/(admin(\/|$)|api\/v1\/auth\/|install(\/|$))/.test(req.path)) {
      res.redirect(308, `${siteUrl(db) ?? ''}${req.originalUrl}`);
      return;
    }
    next();
  });

  // 4. The content language of site and plugin-public requests, from the path prefix (11.8).
  app.use((req, res, next) => {
    const l = locals(res);
    if (l.area === 'site' || l.area === 'plugin-public') {
      l.language = resolveLanguage(req.path);
      l.lang = l.language.lang;
    }
    next();
  });

  // 5. Plugin middleware, phase `early`: no session yet (9.10).
  app.use((req, res, next) => runMiddleware('early', req, res, next));

  // 6. Uploaded files (13.6, 14.7): nosniff, and the sandbox CSP and a download for anything but images, video
  // and audio.
  app.use('/uploads', serveUploads(data.uploads));

  // 7. Not installed: the API answers 503, everything else goes to the wizard.
  app.use((req, res, next) => {
    if (isInstalled()) {
      next();
      return;
    }
    const area = locals(res).area;
    if (area === 'install' || area === 'static') {
      next();
      return;
    }
    if (area === 'api') {
      if (req.method === 'GET' && req.path === '/api/v1/install/status') {
        next();
        return;
      }
      next(new HttpError(503, 'not_installed'));
      return;
    }
    res.redirect(302, '/install');
  });

  // 8. The session from the cookie. A request with Authorization on the API skips it (7.1).
  app.use((req, res, next) => {
    const l = locals(res);
    if (l.area === 'static' || l.area === 'install') {
      next();
      return;
    }
    if (l.area === 'api' && req.get('authorization')) {
      next();
      return;
    }
    const token = readSessionCookie(req, cookieSecure(req, db));
    if (token) {
      const loaded = loadSession(db, token);
      if (loaded) {
        l.user = loaded.user;
        l.session = loaded.session;
      }
    }
    next();
  });

  // 9. The prefix of a language that is not public answers 404, except to users who can edit posts (11.8).
  app.use(async (_req, res, next) => {
    const l = locals(res);
    if (l.language && !l.language.isPublic && !(await can(l.user, 'edit_posts'))) {
      next(new HttpError(404, 'not_found'));
      return;
    }
    next();
  });

  // 10. Plugin middleware, phase `after_session` (9.10).
  app.use((req, res, next) => runMiddleware('after_session', req, res, next));

  // 11. Routers. The API first: CSRF or Basic, JSON only, then the modules of api/index.ts.
  const api = express.Router({ caseSensitive: true });
  api.use(async (req, res, next) => {
    noStore(res);
    const l = locals(res);
    try {
      if (req.get('authorization')) {
        const user = await authenticateBasic(db, req);
        l.user = user;
        l.basicAuth = true;
      } else if (isStateChanging(req.method)) {
        const failure = ORIGIN_ONLY.has(req.path)
          ? checkOrigin(req, siteUrl(db))
          : checkCsrf(req, l.session?.csrf ?? null, siteUrl(db));
        if (failure) throw new HttpError(403, failure);
      }
      if (isStateChanging(req.method)) {
        const hasBody = Number(req.get('content-length') ?? 0) > 0 || req.get('transfer-encoding') !== undefined;
        if (hasBody && !req.is(['application/json', 'multipart/form-data'])) throw new HttpError(415, 'unsupported_media_type');
      }
      next();
    } catch (err) {
      next(err);
    }
  });
  api.use(express.json({ limit: '2.5mb' }));
  registerApi(api, deps);
  api.use((_req, _res, next) => next(new HttpError(404, 'not_found')));
  app.use('/api/v1', api);
  app.use('/api', (_req, _res, next) => next(new HttpError(404, 'not_found')));

  // The admin SPA: index.html for every client route, no-store, the admin CSP, the user's colour scheme and the site
  // title in <title>, which the admin bar and the page titles read (admin/src/app/site.ts).
  const readAdminIndex = adminIndex();
  app.get(['/admin', '/admin/{*splat}'], (req, res, next) => {
    const html = readAdminIndex();
    if (html === null) {
      next(new HttpError(404, 'not_found'));
      return;
    }
    const user = locals(res).user;
    const adminLang = lang(req, res);
    noStore(res);
    res.setHeader('Content-Security-Policy', buildCsp('admin'));
    const title = getOption<string>(db, 'site_title', '') || 'Folio';
    const page = html
      .replace(/<html[^>]*>/, () => `<html lang="${escapeHtml(adminLang)}" data-scheme="${colorScheme(db, user)}">`)
      .replace(/<title>[^<]*<\/title>/, () => `<title>${escapeHtml(title)}</title>`);
    res.type('html').send(page);
  });

  app.use('/install', installRouter(deps));

  const privacyPages = express.Router({ caseSensitive: true });
  registerPrivacyPages(privacyPages, deps);
  app.use('/_folio/privacy', privacyPages);

  // /x/:plugin/* arrives with plugins (P3). Then /preview/:token and the site (8.2), which answers every site path
  // it cannot resolve with the theme's 404.
  app.use(site);

  // 12. Nothing matched: site.not_found, then a plain 404 page. A site GET does not get here: the site router answers
  // it with the theme's 404.
  app.use((req, res, next) => {
    const l = locals(res);
    if (l.area === 'site' || l.area === 'plugin-public' || l.area === 'preview') {
      void doAction('site.not_found', { path: redactPath(req.path), lang: l.lang ?? '', referrer: redactReferrer(req.get('referer') ?? ''), ip: req.ip ?? '' });
    }
    next(new HttpError(404, 'not_found'));
  });

  // 13. Errors: the 7.2 shape for the API, a plain page elsewhere.
  app.use((err: unknown, req: Request, res: Response, _next: NextFunction) => {
    const l = locals(res);
    const requestId = l.requestId ?? '';
    const pluginId = typeof res.locals['plugin'] === 'string' ? res.locals['plugin'] : null;
    const errLang = (() => {
      try {
        return lang(req, res);
      } catch (_e) {
        return 'en';
      }
    })();
    const body = describeError(err, errLang, pluginId ? `plugin.${pluginId}` : null);
    if (body.log) {
      log.error('request failed', {
        reqId: requestId,
        area: l.area,
        path: redactPath(req.path),
        error: err instanceof Error ? (err.stack ?? err.message) : String(err),
      });
    }
    if (res.headersSent) {
      res.end();
      return;
    }
    for (const [name, value] of Object.entries(body.headers)) res.setHeader(name, value);
    res.status(body.status);
    if (l.area === 'api') {
      noStore(res);
      res.json({
        error: {
          code: body.code,
          message: body.message,
          status: body.status,
          requestId,
          ...(body.details.length > 0 ? { details: body.details } : {}),
        },
      });
      return;
    }
    res.removeHeader('Content-Security-Policy');
    res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'");
    if (l.area === 'admin' || l.area === 'install') noStore(res);
    res.type('html').send(errorPage(errLang, body.status, body.message, requestId));
  });

  return app;
}
