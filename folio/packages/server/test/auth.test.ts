import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { registerChallenge } from '../src/auth/challenges.js';
import { hashPassword, needsRehash, passwordProblem, verifyPassword } from '../src/auth/passwords.js';
import { getI18n } from '../src/i18n/catalogs.js';
import { addFilter } from '../src/runtime/hooks.js';
import { ADMIN_PASSWORD, installSite, makeSite, signIn, type TestSite } from './support.js';

let site: TestSite;

beforeEach(async () => {
  site = await makeSite();
  await installSite(site);
});
afterEach(() => site.close());

describe('passwords', () => {
  it('hashes with scrypt N=32768 and verifies', async () => {
    const stored = await hashPassword('a long passphrase here');
    expect(stored).toMatch(/^scrypt\$32768\$8\$1\$[A-Za-z0-9+/=]+\$[A-Za-z0-9+/=]+$/);
    expect(await verifyPassword('a long passphrase here', stored)).toBe(true);
    expect(await verifyPassword('a long passphrase hers', stored)).toBe(false);
    expect(needsRehash(stored)).toBe(false);
    expect(needsRehash(stored.replace('$32768$', '$16384$'))).toBe(true);
  });

  it('refuses short, long and common passwords', () => {
    expect(passwordProblem('short')).toBe('too_short');
    expect(passwordProblem('x'.repeat(1001))).toBe('too_long');
    expect(passwordProblem('qwertyuiop')).toBe('too_common');
    expect(passwordProblem(ADMIN_PASSWORD)).toBeNull();
  });

  it('refuses the 10,000 most common passwords in any case (14.3)', () => {
    const list = readFileSync(new URL('../src/auth/common-passwords.txt', import.meta.url), 'utf8').split('\n');
    expect(list.filter((line) => line !== '').length).toBeGreaterThanOrEqual(10_000);
    expect(passwordProblem('basketball')).toBe('too_common');
    expect(passwordProblem('BasketBall')).toBe('too_common');
    expect(passwordProblem('QWERTYUIOP')).toBe('too_common');
    expect(passwordProblem('basketball court')).toBeNull();
  });
});

describe('login', () => {
  it('signs in with the login or the email and returns Me', async () => {
    const agent = request.agent(site.app);
    const res = await agent.post('/api/v1/auth/login').send({ login: 'demo@example.com', password: ADMIN_PASSWORD });
    expect(res.status).toBe(200);
    expect(res.body.user).toMatchObject({ login: 'demo', role: 'administrator', locale: 'en', colorScheme: 'system' });
    expect(res.body.user.caps).toContain('manage_options');
    const cookie = String(res.headers['set-cookie']);
    expect(cookie).toMatch(/^folio_sid=s[\w-]+; Path=\/; HttpOnly; SameSite=Lax$/);
    const session = await agent.get('/api/v1/session');
    expect(session.body.user.login).toBe('demo');
    expect(session.body.csrf).toMatch(/^[\w-]{40,}$/);
    expect(session.headers['cache-control']).toBe('no-store');
  });

  it('answers a wrong password and an unknown login the same way', async () => {
    const wrong = await request(site.app).post('/api/v1/auth/login').send({ login: 'demo', password: 'not the password' });
    const unknown = await request(site.app).post('/api/v1/auth/login').send({ login: 'nobody', password: 'not the password' });
    for (const res of [wrong, unknown]) {
      expect(res.status).toBe(401);
      expect(res.body.error).toMatchObject({ code: 'login_failed', message: 'Wrong login or password.', status: 401 });
      expect(res.body.error.requestId).toMatch(/^r_[0-9a-f]{8}$/);
      expect(res.headers['set-cookie']).toBeUndefined();
    }
  });

  it('locks a login after five failures', async () => {
    for (let i = 0; i < 4; i++) {
      const res = await request(site.app).post('/api/v1/auth/login').send({ login: 'demo', password: `wrong password ${i}` });
      expect(res.status).toBe(401);
    }
    const fifth = await request(site.app).post('/api/v1/auth/login').send({ login: 'demo', password: 'wrong password 5' });
    expect(fifth.status).toBe(429);
    expect(fifth.body.error.code).toBe('rate_limited');
    expect(Number(fifth.headers['retry-after'])).toBeGreaterThan(0);
    const right = await request(site.app).post('/api/v1/auth/login').send({ login: 'demo', password: ADMIN_PASSWORD });
    expect(right.status).toBe(429);
  });

  it('fails a disabled user like a wrong password', async () => {
    site.db.prepare("UPDATE users SET disabled_at = 1 WHERE login = 'demo'").run();
    const res = await request(site.app).post('/api/v1/auth/login').send({ login: 'demo', password: ADMIN_PASSWORD });
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('login_failed');
  });

  it('lets auth.before_login refuse a login', async () => {
    addFilter('auth.before_login', () => ({ allow: false, code: 'blocked', message: '=Not from here' }), { owner: 'security' });
    const res = await request(site.app).post('/api/v1/auth/login').send({ login: 'demo', password: ADMIN_PASSWORD });
    expect(res.status).toBe(403);
    expect(res.body.error).toMatchObject({ code: 'blocked', message: 'Not from here' });
  });

  it('validates the body and refuses a body that is not JSON', async () => {
    const empty = await request(site.app).post('/api/v1/auth/login').send({ login: '', password: '' });
    expect(empty.status).toBe(422);
    expect(empty.body.error.details).toEqual(
      expect.arrayContaining([expect.objectContaining({ path: 'login', message: 'Required.' })]),
    );
    const form = await request(site.app).post('/api/v1/auth/login').type('form').send('login=demo&password=x');
    expect(form.status).toBe(415);
    expect(form.body.error.code).toBe('unsupported_media_type');
    const broken = await request(site.app).post('/api/v1/auth/login').set('Content-Type', 'application/json').send('{"login":');
    expect(broken.status).toBe(400);
    expect(broken.body.error.code).toBe('invalid_json');
  });
});

describe('CSRF and Origin', () => {
  it('refuses a state-changing call without the CSRF header', async () => {
    const { agent, csrf } = await signIn(site);
    const refused = await agent.post('/api/v1/auth/logout');
    expect(refused.status).toBe(403);
    expect(refused.body.error.code).toBe('csrf_failed');
    const wrong = await agent.post('/api/v1/auth/logout').set('X-Folio-CSRF', 'nope');
    expect(wrong.status).toBe(403);
    const ok = await agent.post('/api/v1/auth/logout').set('X-Folio-CSRF', csrf);
    expect(ok.status).toBe(204);
    const after = await agent.get('/api/v1/session');
    expect(after.body).toMatchObject({ user: null, csrf: null });
  });

  it('refuses a cross-site Origin and Sec-Fetch-Site, also on login', async () => {
    const { agent, csrf } = await signIn(site);
    const origin = await agent.post('/api/v1/auth/logout').set('X-Folio-CSRF', csrf).set('Origin', 'https://evil.example.com');
    expect(origin.status).toBe(403);
    expect(origin.body.error.code).toBe('origin_mismatch');
    const fetchSite = await agent.post('/api/v1/auth/logout').set('X-Folio-CSRF', csrf).set('Sec-Fetch-Site', 'cross-site');
    expect(fetchSite.body.error.code).toBe('origin_mismatch');
    const login = await request(site.app)
      .post('/api/v1/auth/login')
      .set('Origin', 'https://evil.example.com')
      .send({ login: 'demo', password: ADMIN_PASSWORD });
    expect(login.status).toBe(403);
    const sameOrigin = await agent.post('/api/v1/auth/logout').set('X-Folio-CSRF', csrf).set('Origin', 'http://127.0.0.1');
    expect(sameOrigin.status).toBe(204);
  });
});

describe('sessions', () => {
  it('ends a session at its expiry', async () => {
    const { agent } = await signIn(site);
    expect((await agent.get('/api/v1/session')).body.user).not.toBeNull();
    site.db.prepare('UPDATE sessions SET expires_at = ?').run(Date.now() - 1);
    const res = await agent.get('/api/v1/session');
    expect(res.body.user).toBeNull();
    expect(site.db.prepare('SELECT COUNT(*) AS n FROM sessions').get()).toEqual({ n: 0 });
  });

  it('gives a remembered session the configured lifetime', async () => {
    const res = await request(site.app).post('/api/v1/auth/login').send({ login: 'demo', password: ADMIN_PASSWORD, remember: true });
    expect(String(res.headers['set-cookie'])).toMatch(/^folio_sid=p[\w-]+; Path=\/; Expires=/);
    const row = site.db.prepare('SELECT expires_at - created_at AS life FROM sessions').get() as { life: number };
    expect(row.life).toBe(14 * 24 * 3600_000);
  });

  it('returns /users/me for a signed-in user and 401 otherwise', async () => {
    const { agent } = await signIn(site);
    const me = await agent.get('/api/v1/users/me');
    expect(me.status).toBe(200);
    expect(me.body).toMatchObject({ login: 'demo', nicename: 'demo', bio: '', url: '' });
    const anon = await request(site.app).get('/api/v1/users/me');
    expect(anon.status).toBe(401);
    expect(anon.body.error.code).toBe('unauthenticated');
  });
});

describe('HTTPS public URL', () => {
  it('uses __Host-folio_sid and redirects plain http to the public URL', async () => {
    const secure = await makeSite({ FOLIO_PUBLIC_URL: 'https://home.example.net', FOLIO_TRUST_PROXY: 'loopback' });
    try {
      await installSite(secure, { siteUrl: 'https://home.example.net' });
      const plain = await request(secure.app).get('/admin/');
      expect(plain.status).toBe(308);
      expect(plain.headers['location']).toBe('https://home.example.net/admin/');
      const res = await request(secure.app)
        .post('/api/v1/auth/login')
        .set('X-Forwarded-Proto', 'https')
        .send({ login: 'demo', password: ADMIN_PASSWORD });
      expect(res.status).toBe(200);
      expect(String(res.headers['set-cookie'])).toMatch(/^__Host-folio_sid=s[\w-]+; Path=\/; HttpOnly; Secure; SameSite=Lax$/);
    } finally {
      secure.close();
    }
  });
});

describe('login throttling under load (7.6)', () => {
  const throttle = (key: string): number =>
    (site.db.prepare('SELECT failures FROM login_throttle WHERE key = ?').get(key) as { failures: number } | undefined)?.failures ?? 0;

  it('counts parallel guesses before scrypt runs, so a burst gets no more tries than the limit', async () => {
    const burst = await Promise.all(
      Array.from({ length: 30 }, (_v, i) => request(site.app).post('/api/v1/auth/login').send({ login: 'demo', password: `wrong password ${i}` })),
    );
    const statuses = burst.map((r) => r.status);
    expect(statuses.every((s) => s === 401 || s === 429)).toBe(true);
    expect(statuses.filter((s) => s === 401).length).toBeLessThanOrEqual(5);
    expect(throttle('user:demo')).toBe(5);
    const right = await request(site.app).post('/api/v1/auth/login').send({ login: 'demo', password: ADMIN_PASSWORD });
    expect(right.status).toBe(429);
  });

  it('lets at most 10 guesses from one address reach scrypt, whatever logins they name', async () => {
    const burst = await Promise.all(
      Array.from({ length: 30 }, (_v, i) => request(site.app).post('/api/v1/auth/login').send({ login: `nobody${i}`, password: 'not the password' })),
    );
    expect(burst.filter((r) => r.status === 401).length).toBeLessThanOrEqual(10);
    const ip = site.db.prepare("SELECT failures FROM login_throttle WHERE key LIKE 'ip:%'").get() as { failures: number };
    expect(ip.failures).toBe(10);
  });

  it('refuses the right password sent while a burst of wrong ones is being checked', async () => {
    let checking = 0;
    // auth.before_login runs after the attempt is counted and before scrypt.
    addFilter('auth.before_login', (value) => {
      checking++;
      return value;
    });
    const wrong = Array.from({ length: 20 }, (_v, i) =>
      request(site.app).post('/api/v1/auth/login').send({ login: 'demo', password: `wrong password ${i}` }).then((res) => res.status),
    );
    await vi.waitFor(() => expect(checking).toBe(5));
    const right = await request(site.app).post('/api/v1/auth/login').send({ login: 'demo', password: ADMIN_PASSWORD });
    await Promise.all(wrong);
    expect(right.status).toBe(429);
    expect(right.headers['set-cookie']).toBeUndefined();
    expect(checking).toBe(5);
  });

  it('locks the account, not the text typed: the email shares the login lock', async () => {
    for (let i = 0; i < 5; i++) await request(site.app).post('/api/v1/auth/login').send({ login: 'Demo', password: `wrong password ${i}` });
    const byEmail = await request(site.app).post('/api/v1/auth/login').send({ login: 'demo@example.com', password: ADMIN_PASSWORD });
    expect(byEmail.status).toBe(429);
    expect(throttle('user:demo')).toBe(5);
    expect(throttle('user:demo@example.com')).toBe(0);
  });

  it('counts a challenge answer before the plugin checks it (5 per challenge)', async () => {
    let checks = 0;
    registerChallenge({
      id: 'slow-code',
      owner: 'test-guard',
      label: 'Code',
      fields: { code: { type: 'text', label: 'Code' } },
      appliesTo: () => true,
      verify: async () => {
        checks++;
        await new Promise((r) => setTimeout(r, 30));
        return false;
      },
    } as never);
    const first = await request(site.app).post('/api/v1/auth/login').send({ login: 'demo', password: ADMIN_PASSWORD });
    const challengeId = String(first.body.challenge.id);
    const burst = await Promise.all(
      Array.from({ length: 20 }, () =>
        request(site.app).post('/api/v1/auth/challenge').send({ challengeId, kind: 'slow-code', values: { code: '000000' } }),
      ),
    );
    expect(burst.every((r) => r.status === 401)).toBe(true);
    expect(checks).toBe(5);
  });
});

describe('auth.before_login messages (9.7)', () => {
  it('translates a refusal in the domain of the plugin that refused', async () => {
    const dir = join(site.dir, 'test-guard-i18n');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'en.json'), JSON.stringify({ 'login.blocked': 'Signing in from {where} is blocked.' }));
    getI18n().loadExtension('plugin.test-guard', dir);
    try {
      addFilter('auth.before_login', () => ({ allow: false, code: 'blocked', message: 'login.blocked', vars: { where: 'here' } }), {
        owner: 'test-guard',
      });
      addFilter('auth.before_login', (value) => value, { owner: 'other-plugin', priority: 20 });
      const res = await request(site.app).post('/api/v1/auth/login').send({ login: 'demo', password: ADMIN_PASSWORD });
      expect(res.status).toBe(403);
      expect(res.body.error).toMatchObject({ code: 'blocked', message: 'Signing in from here is blocked.' });
    } finally {
      getI18n().removeExtension('plugin.test-guard');
    }
  });

  it('translates a refusal of core in the admin domain', async () => {
    addFilter('auth.before_login', () => ({ allow: false, code: 'forbidden', message: 'server.errors.forbidden' }));
    const res = await request(site.app).post('/api/v1/auth/login').send({ login: 'demo', password: ADMIN_PASSWORD });
    expect(res.status).toBe(403);
    expect(res.body.error.message).not.toBe('server.errors.forbidden');
  });
});

describe('request bodies (7.5)', () => {
  it('refuses unknown keys with 422', async () => {
    const login = await request(site.app).post('/api/v1/auth/login').send({ login: 'demo', password: ADMIN_PASSWORD, extra: 1 });
    expect(login.status).toBe(422);
    expect(login.body.error.code).toBe('validation_failed');
    const challenge = await request(site.app)
      .post('/api/v1/auth/challenge')
      .send({ challengeId: 'x'.repeat(20), kind: 'totp', values: {}, extra: true });
    expect(challenge.status).toBe(422);
  });
});
