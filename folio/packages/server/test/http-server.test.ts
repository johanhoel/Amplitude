// Keep-alive (PLAN 15.3, 15.5): the server keeps an idle connection for 65 s and waits 66 s for request headers.
// With Node's default of 5 s, a client that reused a connection as the server closed it got ECONNRESET. The last
// test starts the built server (`npm run build`), so it also checks that index.ts applies the values.
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { createServer, request as httpRequest, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { appPaths } from '../src/paths.js';
import { HEADERS_TIMEOUT_MS, KEEP_ALIVE_TIMEOUT_MS, applyServerTimeouts } from '../src/runtime/http-server.js';
import { makeSite, type TestSite } from './support.js';

/** The Connection and Keep-Alive headers of one GET on a keep-alive connection. */
function keepAliveHeaders(port: number, path: string): Promise<{ connection: string | undefined; keepAlive: string | undefined }> {
  return new Promise((resolve, reject) => {
    const req = httpRequest({ host: '127.0.0.1', port, path, headers: { connection: 'keep-alive' } }, (res) => {
      res.resume();
      res.on('end', () => {
        req.destroy();
        const keepAlive = res.headers['keep-alive'];
        resolve({ connection: res.headers['connection'], keepAlive: Array.isArray(keepAlive) ? keepAlive.join(', ') : keepAlive });
      });
    });
    req.on('error', reject);
    req.end();
  });
}

let site: TestSite | undefined;
let server: Server | undefined;
afterEach(async () => {
  await new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve()));
  server = undefined;
  site?.close();
  site = undefined;
});

describe('server timeouts', () => {
  it('keeps idle connections for 65 s and waits 66 s for headers', () => {
    expect(KEEP_ALIVE_TIMEOUT_MS).toBe(65_000);
    expect(HEADERS_TIMEOUT_MS).toBe(66_000);
    const plain = createServer();
    expect(plain.keepAliveTimeout).toBe(5_000);
    applyServerTimeouts(plain);
    expect(plain.keepAliveTimeout).toBe(65_000);
    expect(plain.headersTimeout).toBe(66_000);
    expect(plain.headersTimeout).toBeGreaterThan(plain.keepAliveTimeout);
  });

  it('tells clients how long an idle connection stays open', async () => {
    site = await makeSite();
    const app = site.app;
    const listening = await new Promise<Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    server = listening;
    const port = (listening.address() as AddressInfo).port;
    expect((await keepAliveHeaders(port, '/healthz')).keepAlive).toBe('timeout=5');
    applyServerTimeouts(listening);
    expect(await keepAliveHeaders(port, '/healthz')).toEqual({ connection: 'keep-alive', keepAlive: 'timeout=65' });
  });
});

const entry = join(appPaths.root, 'packages', 'server', 'dist', 'index.js');

describe.skipIf(!existsSync(entry))('the built server (needs npm run build)', { timeout: 60_000 }, () => {
  it('answers with Keep-Alive: timeout=65', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'folio-keepalive-'));
    const base = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('FOLIO_')));
    const child = spawn(process.execPath, [entry], {
      env: { ...base, FOLIO_DATA_DIR: dataDir, FOLIO_PORT: '0', FOLIO_HOST: '127.0.0.1', FOLIO_LOG_FORMAT: 'json' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const exited = new Promise<void>((resolve) => child.on('exit', () => resolve()));
    try {
      let output = '';
      const port = await new Promise<number | null>((resolve) => {
        const onData = (chunk: Buffer): void => {
          output += chunk.toString('utf8');
          const m = /listening on :(\d+)/.exec(output);
          if (m) resolve(Number(m[1]));
        };
        child.stdout.on('data', onData);
        child.stderr.on('data', onData);
        void exited.then(() => resolve(null));
      });
      expect(port, output).not.toBeNull();
      expect(await keepAliveHeaders(port ?? 0, '/healthz')).toEqual({ connection: 'keep-alive', keepAlive: 'timeout=65' });
    } finally {
      if (child.exitCode === null) child.kill('SIGTERM');
      await exited;
      rmSync(dataDir, { recursive: true, force: true });
    }
  });
});
