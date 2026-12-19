import { existsSync, readFileSync, statSync } from 'node:fs';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ensureSetupCode, formatSetupCode, normalizeSetupCode } from '../src/auth/setup-code.js';
import { getOption } from '../src/db/options.js';
import { ADMIN_PASSWORD, hiddenField, makeSite, type TestSite } from './support.js';

let site: TestSite;
let code: string;

beforeEach(async () => {
  site = await makeSite();
  code = ensureSetupCode(site.db, site.paths.setupCodeFile, { log: site.log, installUrl: 'http://localhost:8070/install' }) ?? '';
});
afterEach(() => site.close());

describe('setup code', () => {
  it('is 10 Crockford characters in a mode 600 file and logged once at warn', () => {
    expect(code).toMatch(/^[0-9A-HJKMNP-TV-Z]{10}$/);
    expect(readFileSync(site.paths.setupCodeFile, 'utf8').trim()).toBe(formatSetupCode(code));
    expect(statSync(site.paths.setupCodeFile).mode & 0o777).toBe(0o600);
    const warn = site.log.records.find((r) => r['level'] === 'warn');
    expect(warn?.['msg']).toBe(`Folio is not set up. Open http://localhost:8070/install and enter the setup code: ${formatSetupCode(code)}`);
    expect(normalizeSetupCode(formatSetupCode(code).toLowerCase())).toBe(code);
  });
});

describe('before install', () => {
  it('redirects pages to /install and answers the API with 503 except install/status', async () => {
    const page = await request(site.app).get('/admin/');
    expect(page.status).toBe(302);
    expect(page.headers['location']).toBe('/install');
    const api = await request(site.app).get('/api/v1/session');
    expect(api.status).toBe(503);
    expect(api.body.error.code).toBe('not_installed');
    const status = await request(site.app).get('/api/v1/install/status');
    expect(status.body).toEqual({ installed: false });
  });
});

describe('install wizard', () => {
  it('installs the site and signs the administrator in', async () => {
    const agent = request.agent(site.app);
    const first = await agent.get('/install').set('Accept-Language', 'en-GB,en;q=0.8');
    expect(first.status).toBe(200);
    expect(first.headers['content-security-policy']).toContain("script-src 'none'");
    expect(first.headers['cache-control']).toBe('no-store');
    expect(first.text).toContain('Setup code');
    expect(first.text).not.toContain('<script');

    const wrong = await agent.post('/install').type('form').send({ _token: hiddenField(first.text, '_token'), lang: 'en', code: 'AAAA-AAAA-AA' });
    expect(wrong.status).toBe(422);
    expect(wrong.text).toContain('That setup code is wrong.');

    const right = await agent
      .post('/install')
      .type('form')
      .send({ _token: hiddenField(wrong.text, '_token'), lang: 'en', code: formatSetupCode(code).toLowerCase() });
    expect(right.status).toBe(303);
    expect(right.headers['location']).toBe('/install/site?lang=en');
    expect(String(right.headers['set-cookie'])).toMatch(/folio_install=\d+\.[\w-]+; Max-Age=3600; Path=\/install; .*HttpOnly; SameSite=Strict/);

    const form = await agent.get('/install/site?lang=en');
    expect(form.status).toBe(200);
    expect(form.text).toContain('Administrator account');
    // TZ unset: UTC is offered and chosen, not the first zone of the list (Africa/Abidjan).
    expect(form.text).toContain('<option value="UTC" selected>UTC</option>');
    expect(form.text).toMatch(/id="start-starter"[^>]*disabled/);
    const token = hiddenField(form.text, '_token');
    const fields = {
      _token: token,
      lang: 'en',
      siteTitle: 'Demo Site',
      tagline: 'Notes from home',
      language: 'sv',
      timezone: 'Europe/Stockholm',
      noindex: '1',
      login: 'demo',
      email: 'demo@example.com',
      displayName: 'Demo Admin',
      password: ADMIN_PASSWORD,
    };

    const invalid = await agent.post('/install/site').type('form').send({ ...fields, siteTitle: '', email: 'nope', password: 'short' });
    expect(invalid.status).toBe(422);
    expect(invalid.text).toContain('Site title: Required.');
    expect(invalid.text).toContain('Email address: Enter an email address');
    expect(invalid.text).toContain('Password: Use at least 10 characters.');
    expect(invalid.text).not.toContain(ADMIN_PASSWORD);
    const common = await agent.post('/install/site').type('form').send({ ...fields, password: 'Qwertyuiop' });
    expect(common.status).toBe(422);
    expect(common.text).toContain('Password: This password is on the list of common passwords. Choose another.');

    const done = await agent.post('/install/site').type('form').send(fields);
    expect(done.status).toBe(303);
    expect(done.headers['location']).toBe('/admin/');
    expect(String(done.headers['set-cookie'])).toMatch(/folio_sid=s/);

    const session = await agent.get('/api/v1/session');
    expect(session.body.user).toMatchObject({ login: 'demo', role: 'administrator' });
    expect(getOption(site.db, 'site_title')).toBe('Demo Site');
    expect(getOption(site.db, 'default_language')).toBe('sv');
    expect(getOption(site.db, 'timezone')).toBe('Europe/Stockholm');
    expect(getOption(site.db, 'search_engines_visible')).toBe(false);
    expect(getOption(site.db, 'admin_language')).toBe('en');
    expect(String(getOption(site.db, 'site_url'))).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
    expect(site.db.prepare('SELECT code, url_prefix, public FROM languages').all()).toEqual([{ code: 'sv', url_prefix: 'sv', public: 1 }]);
    const category = site.db.prepare("SELECT id, name FROM terms WHERE taxonomy = 'category'").get() as { id: number; name: string };
    expect(category.name).toBe('Uncategorized');
    expect(getOption(site.db, 'default_category')).toBe(category.id);
    expect(existsSync(site.paths.setupCodeFile)).toBe(false);

    expect((await agent.get('/install')).status).toBe(404);
    expect((await agent.get('/install/site')).status).toBe(404);
    expect((await agent.get('/api/v1/install/status')).body).toEqual({ installed: true });
  });

  it('sends /install/site back to the code screen without the cookie', async () => {
    const res = await request(site.app).get('/install/site?lang=en');
    expect(res.status).toBe(303);
    expect(res.headers['location']).toBe('/install?lang=en');
  });

  it('refuses a form without a valid token and a cross-site post', async () => {
    const noToken = await request(site.app).post('/install').type('form').send({ lang: 'en', code });
    expect(noToken.status).toBe(400);
    expect(noToken.text).toContain('The form expired.');
    const page = await request(site.app).get('/install');
    const cross = await request(site.app)
      .post('/install')
      .set('Origin', 'https://evil.example.com')
      .type('form')
      .send({ _token: hiddenField(page.text, '_token'), lang: 'en', code });
    expect(cross.status).toBe(403);
  });

  it('allows five wrong codes per IP per hour', async () => {
    const page = await request(site.app).get('/install');
    const token = hiddenField(page.text, '_token');
    const statuses: number[] = [];
    for (let i = 0; i < 6; i++) {
      const res = await request(site.app).post('/install').type('form').send({ _token: token, lang: 'en', code: 'AAAA-AAAA-AA' });
      statuses.push(res.status);
    }
    expect(statuses).toEqual([422, 422, 422, 422, 429, 429]);
    const right = await request(site.app).post('/install').type('form').send({ _token: token, lang: 'en', code });
    expect(right.status).toBe(429);
  });

  it('shows the wizard in the language asked for', async () => {
    const res = await request(site.app).get('/install?lang=sv');
    expect(res.text).toContain('<html lang="sv">');
    expect(res.text).toMatch(/<option value="sv" selected>Svenska<\/option>/);
  });
});
