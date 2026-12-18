import { join } from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
import { register } from '../../src/api/i18n.js';
import { HttpError, type AppDeps } from '../../src/app.js';
import { buildBundle, bundleFor, etagMatches } from '../../src/i18n/bundle.js';
import { initI18n, peekI18n } from '../../src/i18n/catalogs.js';
import { addOverride, makeDb, makeTree, memoryLogger, SAMPLE_TREE } from './helpers.js';

type Db = ReturnType<typeof makeDb>;
const cleanups: (() => void)[] = [];

afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
});

/** The API router with only the i18n module, an optional session user and the error shape of PLAN 7.2. */
function makeApp(opts: { user?: { locale: string | null }; load?: boolean } = {}): { app: express.Express; db: Db } {
  const { root, cleanup } = makeTree(SAMPLE_TREE);
  cleanups.push(cleanup);
  const db = makeDb();
  const log = memoryLogger();
  if (opts.load !== false) {
    initI18n({
      db,
      log,
      localesDir: join(root, 'locales'),
      extensionRoots: [
        { kind: 'theme', dir: join(root, 'themes') },
        { kind: 'plugin', dir: join(root, 'plugins') },
      ],
    });
  }
  const deps = { db, log, config: { dataDir: join(root, 'data') }, registry: {} } as unknown as AppDeps;
  const app = express();
  app.use((_req, res, next) => {
    if (opts.user) res.locals['user'] = { id: 1, ...opts.user };
    next();
  });
  const api = express.Router();
  register(api, deps);
  api.use((_req, _res, next) => next(new HttpError(404, 'not_found')));
  app.use('/api/v1', api);
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const e = err instanceof HttpError ? err : new HttpError(500, 'internal');
    res.status(e.status).json({ error: { code: e.code, status: e.status, vars: e.vars } });
  });
  return { app, db };
}

describe('GET /api/v1/i18n/bundle (PLAN 7.4, 11.1)', () => {
  it('serves each asked domain for the language with the fallbacks applied', async () => {
    const { app } = makeApp();
    const res = await request(app).get('/api/v1/i18n/bundle?lang=sv&domains=admin,plugin.forms');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/^application\/json/);
    expect(res.body).toEqual({
      lang: 'sv',
      catalogs: {
        admin: {
          'shell.title': 'Översikt',
          'shell.only_english': 'Only in English',
          'shell.comments': { one: '{count} kommentar', other: '{count} kommentarer' },
          'server.errors.not_found': 'Not found.',
          'server.errors.validation_failed': 'Check the fields.',
        },
        'plugin.forms': { 'manifest.name': 'Formulär', 'fields.email': 'E-post' },
      },
    });
  });

  it('defaults to the admin domain', async () => {
    const { app } = makeApp();
    const res = await request(app).get('/api/v1/i18n/bundle?lang=fi');
    expect(Object.keys(res.body.catalogs)).toEqual(['admin']);
    expect(res.body.catalogs.admin['server.errors.not_found']).toBe('Ei löytynyt.');
    expect(res.body.catalogs.admin['shell.title']).toBe('Dashboard');
  });

  it('sends an ETag, asks the browser to revalidate, and answers 304 when it still holds', async () => {
    const { app } = makeApp();
    const first = await request(app).get('/api/v1/i18n/bundle?lang=sv');
    const etag = String(first.headers['etag']);
    expect(etag).toMatch(/^"[A-Za-z0-9_-]{43}"$/);
    expect(first.headers['cache-control']).toBe('no-cache');

    const again = await request(app).get('/api/v1/i18n/bundle?lang=sv').set('If-None-Match', etag);
    expect(again.status).toBe(304);
    expect(again.text).toBe('');
    expect(again.headers['etag']).toBe(etag);

    const weak = await request(app).get('/api/v1/i18n/bundle?lang=sv').set('If-None-Match', `"other", W/${etag}`);
    expect(weak.status).toBe(304);

    const other = await request(app).get('/api/v1/i18n/bundle?lang=fi').set('If-None-Match', etag);
    expect(other.status).toBe(200);
    expect(other.headers['etag']).not.toBe(etag);
  });

  it('changes the ETag when an override is saved and reloaded', async () => {
    const { app, db } = makeApp();
    const before = await request(app).get('/api/v1/i18n/bundle?lang=sv');
    addOverride(db, { domain: 'admin', lang: 'sv', key: 'shell.title', value: 'Start' });
    peekI18n()?.reloadOverrides();
    const beforeTag = String(before.headers['etag']);
    const after = await request(app).get('/api/v1/i18n/bundle?lang=sv').set('If-None-Match', beforeTag);
    expect(after.status).toBe(200);
    expect(after.body.catalogs.admin['shell.title']).toBe('Start');
    expect(after.headers['etag']).not.toBe(beforeTag);
  });

  it('uses the signed-in user\'s language without lang, and says the answer varies', async () => {
    const { app } = makeApp({ user: { locale: 'sv' } });
    const res = await request(app).get('/api/v1/i18n/bundle').set('Accept-Language', 'fi');
    expect(res.body.lang).toBe('sv');
    expect(res.headers['vary']).toBe('Accept-Language, Cookie');
  });

  it('uses Accept-Language without a session and without lang', async () => {
    const { app } = makeApp();
    const res = await request(app).get('/api/v1/i18n/bundle').set('Accept-Language', 'fi-FI,en;q=0.5');
    expect(res.body.lang).toBe('fi');
    const none = await request(app).get('/api/v1/i18n/bundle');
    expect(none.body.lang).toBe('en');
  });

  it('does not vary when lang is given', async () => {
    const { app } = makeApp();
    const res = await request(app).get('/api/v1/i18n/bundle?lang=sv');
    expect(res.headers['vary']).toBeUndefined();
  });

  it('takes an upper-case code, ignores unknown query keys, and serves an unknown language in English', async () => {
    const { app } = makeApp();
    const upper = await request(app).get('/api/v1/i18n/bundle?lang=PT-BR&v=3');
    expect(upper.status).toBe(200);
    expect(upper.body.lang).toBe('pt-br');
    expect(upper.body.catalogs.admin['shell.only_english']).toBe('Só no Brasil');
    expect(upper.body.catalogs.admin['shell.title']).toBe('Painel');
    const unknown = await request(app).get('/api/v1/i18n/bundle?lang=xh');
    expect(unknown.body.catalogs.admin['shell.title']).toBe('Dashboard');
  });

  it('gives an empty catalog for a domain with no text', async () => {
    const { app } = makeApp();
    const res = await request(app).get('/api/v1/i18n/bundle?lang=sv&domains=admin,plugin.gone,admin');
    expect(Object.keys(res.body.catalogs)).toEqual(['admin', 'plugin.gone']);
    expect(res.body.catalogs['plugin.gone']).toEqual({});
  });

  it('answers 422 for a bad language code or domain list', async () => {
    const { app } = makeApp();
    for (const query of [
      'lang=../../etc',
      'lang=svenska',
      'lang=sv&lang=fi',
      'domains=admin,evil',
      'domains=',
      'domains=,,',
      `domains=${Array.from({ length: 51 }, (_, i) => `plugin.p${i}`).join(',')}`,
      'domains=theme.Base',
    ]) {
      const res = await request(app).get(`/api/v1/i18n/bundle?${query}`);
      expect([query, res.status, res.body.error?.code]).toEqual([query, 422, 'validation_failed']);
    }
  });

  it('answers HEAD without a body', async () => {
    const { app } = makeApp();
    const res = await request(app).head('/api/v1/i18n/bundle?lang=sv');
    expect(res.status).toBe(200);
    expect(res.headers['etag']).toBeDefined();
  });

  it('leaves other methods on the bundle to the 404 handler', async () => {
    const { app } = makeApp();
    const res = await request(app).post('/api/v1/i18n/bundle').send({});
    expect(res.status).toBe(404);
  });

  it('answers the Translations screen routes with 501 until P3', async () => {
    const { app } = makeApp();
    for (const [method, path] of [
      ['get', '/api/v1/i18n/domains'],
      ['get', '/api/v1/i18n/strings'],
      ['put', '/api/v1/i18n/strings'],
      ['delete', '/api/v1/i18n/strings'],
      ['get', '/api/v1/i18n/export'],
      ['post', '/api/v1/i18n/import'],
      ['get', '/api/v1/ui-languages'],
      ['post', '/api/v1/ui-languages'],
    ] as const) {
      const res = await request(app)[method](path);
      expect([path, res.status, res.body.error]).toEqual([
        path,
        501,
        { code: 'not_implemented', status: 501, vars: { phase: 'P3' } },
      ]);
    }
  });

  it('loads the catalogs for the app\'s database when none are loaded for it', () => {
    const { db } = makeApp({ load: false });
    expect(peekI18n()?.db).toBe(db);
  });
});

describe('bundle helpers', () => {
  it('etagMatches compares weakly and takes lists and *', () => {
    expect(etagMatches(undefined, '"a"')).toBe(false);
    expect(etagMatches('"a"', '"a"')).toBe(true);
    expect(etagMatches('W/"a"', '"a"')).toBe(true);
    expect(etagMatches('"b", "a"', '"a"')).toBe(true);
    expect(etagMatches('*', '"a"')).toBe(true);
    expect(etagMatches('"b"', '"a"')).toBe(false);
  });

  it('bundleFor reuses a built bundle until the catalogs change', () => {
    const { root, cleanup } = makeTree(SAMPLE_TREE);
    cleanups.push(cleanup);
    const i18n = initI18n({ localesDir: join(root, 'locales'), extensionRoots: [], log: memoryLogger() });
    const first = bundleFor(i18n, 'sv', ['admin', 'site']);
    expect(bundleFor(i18n, 'sv', ['admin', 'site'])).toBe(first);
    expect(JSON.parse(first.body)).toEqual(buildBundle(i18n, 'sv', ['admin', 'site']));
    i18n.reloadOverrides();
    const rebuilt = bundleFor(i18n, 'sv', ['admin', 'site']);
    expect(rebuilt).not.toBe(first);
    expect(rebuilt.etag).toBe(first.etag);
  });
});
