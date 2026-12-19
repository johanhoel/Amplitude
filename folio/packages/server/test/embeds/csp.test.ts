// The embed frame hosts in the CSP (PLAN 14.6) and /_folio/embed.js as a static file (4.5, 8.1 step 2).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { EMBED_FRAME_ORIGINS, EMBED_PROVIDERS, parseEmbedUrl } from '@folio/shared/util';
import { appPaths } from '../../src/paths.js';
import { EMBED_FRAME_HOSTS, buildCsp } from '../../src/security/csp.js';
import { makeSite, type TestSite } from '../support.js';
import { EMBED_SAMPLES } from './samples.js';

const EMBED_JS = join(appPaths.serverStatic, 'embed.js');

function directives(policy: string): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const part of policy.split(';')) {
    const [name, ...values] = part.trim().split(/\s+/);
    if (name) out.set(name, values);
  }
  return out;
}

/** The ORIGINS list inside embed.js. */
function scriptOrigins(): string[] {
  const source = readFileSync(EMBED_JS, 'utf8');
  const list = /var ORIGINS = \[([^\]]*)\]/.exec(source)?.[1] ?? '';
  return [...list.matchAll(/'([^']+)'/g)].map((m) => m[1] ?? '');
}

describe('frame-src', () => {
  it('lists the six provider hosts on the site and in the admin, and nothing else', () => {
    const site = directives(buildCsp('site')).get('frame-src');
    const preview = directives(buildCsp('preview')).get('frame-src');
    const admin = directives(buildCsp('admin')).get('frame-src');
    expect(site).toEqual([...EMBED_FRAME_ORIGINS]);
    expect(preview).toEqual([...EMBED_FRAME_ORIGINS]);
    expect(admin).toEqual(["'self'", ...EMBED_FRAME_ORIGINS]);
    expect(site).toEqual([
      'https://www.youtube-nocookie.com',
      'https://player.vimeo.com',
      'https://open.spotify.com',
      'https://w.soundcloud.com',
      'https://www.openstreetmap.org',
      'https://www.google.com',
    ]);
    expect([...EMBED_FRAME_HOSTS]).toEqual([...EMBED_FRAME_ORIGINS]);
  });

  it('covers the frame of every provider, the map providers included', () => {
    const site = directives(buildCsp('site')).get('frame-src') ?? [];
    expect(new Set(EMBED_SAMPLES.map((s) => s.provider))).toEqual(new Set(EMBED_PROVIDERS));
    for (const sample of EMBED_SAMPLES) {
      const info = parseEmbedUrl(sample.url);
      expect(info, sample.url).not.toBeNull();
      expect(site).toContain(new URL(info?.src ?? '').origin);
    }
  });

  it('keeps the frame hosts out of every other directive and the install page', () => {
    for (const [name, values] of directives(buildCsp('site'))) {
      if (name === 'frame-src') continue;
      for (const host of EMBED_FRAME_ORIGINS) expect(values, name).not.toContain(host);
    }
    expect(directives(buildCsp('install')).get('frame-src')).toBeUndefined();
    expect(buildCsp('install')).toContain("default-src 'self'");
  });

  it('gives the site script-src only self and hashes, so embed.js runs as a file and inline code does not', () => {
    const site = directives(buildCsp('site', { scriptHashes: ["'sha256-AAAA'", "'unsafe-inline'"] }));
    expect(site.get('script-src')).toEqual(["'self'", "'sha256-AAAA'"]);
    expect(site.get('object-src')).toEqual(["'none'"]);
  });

  it('refuses frame hosts a csp.directives addition gets wrong', () => {
    const policy = buildCsp('site', { directives: { 'frame-src': ['*', 'http://maps.test', "'unsafe-inline'", 'https://maps.test'] } });
    const frames = directives(policy).get('frame-src') ?? [];
    expect(frames).toContain('https://maps.test');
    expect(frames).not.toContain('*');
    expect(frames).not.toContain('http://maps.test');
    expect(frames).not.toContain("'unsafe-inline'");
  });

  it('uses the same origins as embed.js', () => {
    expect(scriptOrigins()).toEqual([...EMBED_FRAME_ORIGINS]);
  });
});

describe('/_folio/embed.js', () => {
  let site: TestSite;
  beforeAll(async () => {
    site = await makeSite();
  });
  afterAll(() => site.close());

  it('is served as JavaScript with the base headers, before the site is installed', async () => {
    const res = await request(site.app).get('/_folio/embed.js');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/^(text|application)\/javascript/);
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['cache-control']).toMatch(/max-age=\d+/);
    expect(res.text).toBe(readFileSync(EMBED_JS, 'utf8'));
  });

  it('is small and has no code a strict CSP or a provider would need', () => {
    const source = readFileSync(EMBED_JS, 'utf8');
    expect(Buffer.byteLength(source)).toBeLessThan(2048);
    expect(source).not.toMatch(/\beval\b|new Function|innerHTML|document\.write|setTimeout\(\s*['"`]/);
    expect(source).not.toMatch(/\bfetch\(|XMLHttpRequest|sendBeacon|new Image\b/);
    // The frame gets the attributes of 4.5.
    expect(source).toContain("'strict-origin-when-cross-origin'");
    expect(source).toContain("'encrypted-media; picture-in-picture; fullscreen'");
    expect(source).toContain("setAttribute('loading', 'lazy')");
  });

  it('answers 404 for files that are not in static/', async () => {
    expect((await request(site.app).get('/_folio/embed.js.map')).status).toBe(404);
    expect((await request(site.app).get('/_folio/..%2fsrc%2findex.ts')).status).toBe(404);
  });
});
