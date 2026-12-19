import type { Router } from 'express';
import { z } from 'zod';
import { parseDomain } from '@folio/shared/i18n';
import { LANGUAGE_CODE_RE } from '@folio/shared/lang';
import type { AppDeps } from '../app.js';
import { requestLanguage, sessionUser } from '../i18n/admin-language.js';
import { bundleFor, DEFAULT_BUNDLE_DOMAINS, etagMatches, MAX_BUNDLE_DOMAINS } from '../i18n/bundle.js';
import { getI18n, initI18n, peekI18n } from '../i18n/catalogs.js';
import { validationError } from '../runtime/errors.js';
import { notImplemented } from './index.js';

const domainName = z.string().refine((domain) => parseDomain(domain) !== null, { params: { code: 'invalid_value' } });

/**
 * `?lang=sv&domains=admin,plugin.forms`. Both are optional: `lang` defaults to the requester's admin language and
 * `domains` to `admin`. Other query keys (a cache buster) are ignored.
 */
const bundleQuery = z.object({
  lang: z.string().trim().toLowerCase().regex(LANGUAGE_CODE_RE).optional(),
  domains: z
    .string()
    .max(4000)
    .optional()
    .transform((raw) =>
      raw === undefined
        ? [...DEFAULT_BUNDLE_DOMAINS]
        : [...new Set(raw.split(',').map((domain) => domain.trim()).filter((domain) => domain !== ''))],
    )
    .pipe(z.array(domainName).min(1).max(MAX_BUNDLE_DOMAINS)),
});

/**
 * The translation bundle and the Translations screen routes (PLAN 7.4, 11.1, 11.2). Owner: W12.
 * The bundle works from P0; the Translations screen routes answer 501 until P3.
 */
export function register(router: Router, deps: AppDeps): void {
  // The catalogs belong to the app's database (overrides, ui_languages, admin_language). index.ts may load them
  // before the app is built; otherwise they load here.
  if (peekI18n()?.db !== deps.db) initI18n({ db: deps.db, log: deps.log, dataDir: deps.config.dataDir });

  router.get('/i18n/bundle', (req, res, next) => {
    const query = bundleQuery.safeParse(req.query, { reportInput: true });
    if (!query.success) {
      next(validationError(query.error));
      return;
    }
    const lang = query.data.lang ?? requestLanguage(req, sessionUser(res));
    const built = bundleFor(getI18n(), lang, query.data.domains);
    // The API default is no-store (14.5); the bundle may be kept, but only after asking whether its ETag still holds.
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('ETag', built.etag);
    if (query.data.lang === undefined) res.vary('Accept-Language').vary('Cookie');
    if (etagMatches(req.get('if-none-match'), built.etag)) {
      res.status(304).end();
      return;
    }
    res.type('application/json').send(built.body);
  });

  router.all(['/i18n/domains', '/i18n/strings', '/i18n/export', '/i18n/import', '/ui-languages'], notImplemented('P3'));
}
