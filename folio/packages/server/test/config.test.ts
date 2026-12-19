import { describe, expect, it } from 'vitest';
import { ConfigError, httpsPublicUrl, loadConfig } from '../src/config.js';

function problems(env: Record<string, string>): string[] {
  try {
    loadConfig(env);
  } catch (err) {
    if (err instanceof ConfigError) return [...err.problems];
    throw err;
  }
  return [];
}

describe('loadConfig', () => {
  it('uses the defaults of 15.4', () => {
    const config = loadConfig({ FOLIO_DATA_DIR: '/data' });
    expect(config.port).toBe(8070);
    expect(config.host).toBe('0.0.0.0');
    expect(config.publicUrl).toBeNull();
    expect(config.trustProxy).toBe(false);
    expect(config.hsts).toBe(false);
    expect(config.uploadMaxMb).toBe(32);
    expect(config.imageMaxPixels).toBe(50_000_000);
    expect(config.minFreeMb).toBe(500);
    expect(config.sessionDays).toBe(14);
    expect(config.logLevel).toBe('info');
    expect(config.logFormat).toBe('json');
    expect(config.safeMode).toBe(false);
    expect(config.importMaxMb).toBe(256);
    expect(config.timezone).toBe('UTC');
    expect(typeof config.version).toBe('string');
  });

  it('treats empty values as unset and parses flags', () => {
    const config = loadConfig({ FOLIO_DATA_DIR: '/data', FOLIO_PORT: '', FOLIO_HSTS: '1', FOLIO_SAFE_MODE: 'true' });
    expect(config.port).toBe(8070);
    expect(config.hsts).toBe(true);
    expect(config.safeMode).toBe(true);
  });

  it('takes an http(s) origin as FOLIO_PUBLIC_URL and drops a trailing slash', () => {
    expect(loadConfig({ FOLIO_PUBLIC_URL: 'https://home.example.net/' }).publicUrl).toBe('https://home.example.net');
    expect(loadConfig({ FOLIO_PUBLIC_URL: 'http://192.168.1.20:8070' }).publicUrl).toBe('http://192.168.1.20:8070');
    expect(httpsPublicUrl(loadConfig({ FOLIO_PUBLIC_URL: 'https://home.example.net' }))).toBe(true);
    expect(httpsPublicUrl(loadConfig({}))).toBe(false);
  });

  it('refuses a public URL with a path or another scheme', () => {
    expect(problems({ FOLIO_PUBLIC_URL: 'https://example.com/blog' }).join()).toMatch(/FOLIO_PUBLIC_URL/);
    expect(problems({ FOLIO_PUBLIC_URL: 'ftp://example.com' }).join()).toMatch(/FOLIO_PUBLIC_URL/);
    expect(problems({ FOLIO_PUBLIC_URL: 'not a url' }).join()).toMatch(/FOLIO_PUBLIC_URL/);
  });

  it('parses FOLIO_TRUST_PROXY as a name, a hop count or addresses', () => {
    expect(loadConfig({ FOLIO_TRUST_PROXY: 'loopback' }).trustProxy).toEqual(['loopback']);
    expect(loadConfig({ FOLIO_TRUST_PROXY: '1' }).trustProxy).toBe(1);
    expect(loadConfig({ FOLIO_TRUST_PROXY: '172.16.0.0/12, 192.168.1.10' }).trustProxy).toEqual(['172.16.0.0/12', '192.168.1.10']);
    expect(problems({ FOLIO_TRUST_PROXY: 'everyone' }).join()).toMatch(/FOLIO_TRUST_PROXY/);
    expect(problems({ FOLIO_TRUST_PROXY: '10.0.0.0/99' }).join()).toMatch(/FOLIO_TRUST_PROXY/);
  });

  it('lists every bad value, one line each', () => {
    const list = problems({ FOLIO_PORT: 'eighty', FOLIO_LOG_LEVEL: 'loud', FOLIO_SESSION_DAYS: '0' });
    expect(list).toHaveLength(3);
    expect(list.join('\n')).toMatch(/FOLIO_PORT/);
    expect(list.join('\n')).toMatch(/FOLIO_LOG_LEVEL/);
  });

  it('requires a demo password with FOLIO_DEMO=1', () => {
    expect(problems({ FOLIO_DEMO: '1' }).join()).toMatch(/FOLIO_DEMO_PASSWORD/);
    expect(problems({ FOLIO_DEMO: '1', FOLIO_DEMO_PASSWORD: 'short' }).join()).toMatch(/FOLIO_DEMO_PASSWORD/);
    expect(loadConfig({ FOLIO_DEMO: '1', FOLIO_DEMO_PASSWORD: 'a long demo password' }).demo).toBe(true);
  });
});
