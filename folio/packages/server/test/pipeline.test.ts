// The request pipeline of PLAN 8.1 at its edges: routing and the HTTPS rule by exact case (14.3), no tokens in the
// request log (14.9), 4xx errors from Express middleware in the 7.2 shape, and the capability of every API route
// (14.4).
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { redactPath } from '../src/app.js';
import { redactReferrer } from '../src/log.js';
import { addAction } from '../src/runtime/hooks.js';
import { ADMIN_PASSWORD, installSite, makeSite, signIn, type TestSite } from './support.js';

let site: TestSite;

beforeEach(async () => {
  site = await makeSite();
});
afterEach(() => site.close());

describe('routing by exact case (14.3)', () => {
  it('does not serve the API or the admin under another case, so the HTTPS rule cannot be stepped around', async () => {
    const secure = await makeSite({ FOLIO_PUBLIC_URL: 'https://home.example.net', FOLIO_TRUST_PROXY: 'loopback' });
    try {
      await installSite(secure, { siteUrl: 'https://home.example.net' });
      const upper = await request(secure.app).post('/API/v1/auth/login').send({ login: 'demo', password: ADMIN_PASSWORD });
      expect(upper.status).toBe(404);
      expect(upper.headers['set-cookie']).toBeUndefined();
      const mixed = await request(secure.app).post('/api/V1/auth/login').send({ login: 'demo', password: ADMIN_PASSWORD });
      expect(mixed.status).toBe(404);
      expect(mixed.headers['set-cookie']).toBeUndefined();
      // /Admin is a site path: the site router adds the trailing slash, then answers with the theme's 404.
      const admin = await request(secure.app).get('/Admin').redirects(1);
      expect(admin.status).toBe(404);
      expect(admin.text).not.toContain('<div id="root"');
      const plain = await request(secure.app).post('/api/v1/auth/login').send({ login: 'demo', password: ADMIN_PASSWORD });
      expect(plain.status).toBe(308);
    } finally {
      secure.close();
    }
  });

  it('sends another case of /install to the wizard like any page before install', async () => {
    const res = await request(site.app).post('/Install').type('form').send('code=x');
    expect(res.status).toBe(302);
    expect(res.headers['location']).toBe('/install');
  });
});

describe('request log (14.9, 15.6)', () => {
  it('never writes a reset, invite or preview token', async () => {
    await installSite(site);
    const seen: string[] = [];
    addAction('request.finished', (e) => {
      seen.push(e.path);
    });
    const token = 'GZmPExLJyRm8snvVpkLXzAvEXF6yKgsOS5B9fHLe5fQ';
    await request(site.app).get(`/api/v1/auth/token/${token}`);
    await request(site.app).get('/preview/AbCdEfSecretPreviewToken123');
    await vi.waitFor(() => expect(seen).toHaveLength(2));
    expect(seen).toEqual(['/api/v1/auth/token/:token', '/preview/:token']);
    const lines = JSON.stringify(site.log.records);
    expect(lines).not.toContain(token);
    expect(lines).not.toContain('AbCdEfSecretPreviewToken123');
  });

  it('never hands a token in the referrer to request.finished or site.not_found', async () => {
    await installSite(site);
    const token = 'GZmPExLJyRm8snvVpkLXzAvEXF6yKgsOS5B9fHLe5fQ';
    const finished: string[] = [];
    const notFound: string[] = [];
    addAction('request.finished', (e) => {
      finished.push(e.referrer);
    });
    addAction('site.not_found', (e) => {
      notFound.push(e.referrer);
    });
    // Same-origin subresources of a preview page send its full URL as Referer.
    await request(site.app).get('/_folio/blocks.css').set('Referer', `http://127.0.0.1/preview/${token}`);
    // The site router's 404 (GET) and the app's (a POST nothing answers).
    await request(site.app).get('/no-such-page/').set('Referer', `http://127.0.0.1/preview/${token}`);
    await request(site.app).post('/no-such-page/').set('Referer', `http://127.0.0.1/admin/login/reset?token=${token}`);
    await request(site.app).get('/_folio/blocks.css').set('Referer', `http://127.0.0.1/api/v1/auth/token/${token}`);
    await vi.waitFor(() => expect(finished).toHaveLength(4));
    await vi.waitFor(() => expect(notFound).toHaveLength(2));
    expect(finished).toEqual([
      'http://127.0.0.1/preview/:token',
      'http://127.0.0.1/preview/:token',
      'http://127.0.0.1/admin/login/reset',
      'http://127.0.0.1/api/v1/auth/token/:token',
    ]);
    expect(notFound).toEqual(['http://127.0.0.1/preview/:token', 'http://127.0.0.1/admin/login/reset']);
  });

  it('keeps the origin and path of an outside referrer and drops anything that is not a URL', () => {
    expect(redactReferrer('https://search.example.com/results?q=harbour#top')).toBe('https://search.example.com/results');
    expect(redactReferrer('https://example.com')).toBe('https://example.com/');
    expect(redactReferrer('')).toBe('');
    expect(redactReferrer('not a url')).toBe('');
    expect(redactReferrer('javascript:alert(1)')).toBe('');
    expect(redactReferrer('android-app://com.example.app/')).toBe('');
  });

  it('keeps every other path as it is', () => {
    expect(redactPath('/api/v1/posts/12')).toBe('/api/v1/posts/12');
    expect(redactPath('/api/v1/auth/login')).toBe('/api/v1/auth/login');
    expect(redactPath('/api/v1/auth/token/abc/more')).toBe('/api/v1/auth/token/:token/more');
    expect(redactPath('/preview/')).toBe('/preview/');
  });
});

describe('errors from Express middleware (7.2)', () => {
  it('answers a missing admin asset with 404, not 500, and logs no error', async () => {
    await installSite(site);
    const res = await request(site.app).get('/admin/assets/nope.js');
    expect(res.status).toBe(404);
    expect(site.log.records.filter((r) => r['level'] === 'error')).toEqual([]);
  });

  it('answers a path outside the asset folder with 403', async () => {
    await installSite(site);
    const res = await request(site.app).get('/admin/assets/..%2findex.html');
    expect(res.status).toBe(403);
    expect(site.log.records.filter((r) => r['level'] === 'error')).toEqual([]);
  });

  it('answers a body over the limit with 413 payload_too_large', async () => {
    await installSite(site);
    const fields = Array.from({ length: 60 }, (_v, i) => `f${i}=x`).join('&');
    const res = await request(site.app).post('/install').type('form').send(fields);
    expect(res.status).toBe(404);
    const before = await makeSite();
    try {
      const big = await request(before.app).post('/install').type('form').send(fields);
      expect(big.status).toBe(413);
      expect(before.log.records.filter((r) => r['level'] === 'error')).toEqual([]);
    } finally {
      before.close();
    }
  });
});

describe('API capabilities (14.4)', () => {
  it('answers the command list to signed-in users only', async () => {
    await installSite(site);
    const anon = await request(site.app).get('/api/v1/admin/commands');
    expect(anon.status).toBe(401);
    expect(anon.body.error.code).toBe('unauthenticated');
    const { agent } = await signIn(site);
    const res = await agent.get('/api/v1/admin/commands');
    expect(res.status).toBe(200);
    expect(res.body).toEqual([]);
  });
});
