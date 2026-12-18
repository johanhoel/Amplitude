// FOLIO_DEMO=1 at server start (PLAN 15.4, 15.5, 16.3), with the built server: the demo is seeded before the server
// listens, so the first answer already says installed and no setup code is made; a second start adds nothing; a
// password the rules refuse stops the server. Needs `npm run build` (packages/server/dist and demo/dist).
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { appPaths } from '../../src/paths.js';
import { TEST_DEMO_PASSWORD } from './helpers.js';

const entry = join(appPaths.root, 'packages', 'server', 'dist', 'index.js');
const seed = fileURLToPath(new URL('../../demo/dist/demo.js', import.meta.url));
const built = existsSync(entry) && existsSync(seed);

interface Started {
  child: ChildProcess;
  output: () => string;
  port: number | null;
  exit: Promise<number | null>;
}

function start(dataDir: string, env: Record<string, string> = {}): Promise<Started> {
  const base = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('FOLIO_')));
  const child = spawn(process.execPath, [entry], {
    env: {
      ...base,
      FOLIO_DATA_DIR: dataDir,
      FOLIO_PORT: '0',
      FOLIO_HOST: '127.0.0.1',
      FOLIO_LOG_FORMAT: 'json',
      FOLIO_DEMO: '1',
      FOLIO_DEMO_PASSWORD: TEST_DEMO_PASSWORD,
      ...env,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let text = '';
  const exit = new Promise<number | null>((resolve) => child.on('exit', (code) => resolve(code)));
  return new Promise((resolve) => {
    const done = (port: number | null): void => resolve({ child, output: () => text, port, exit });
    const onData = (chunk: Buffer): void => {
      text += chunk.toString('utf8');
      const m = /listening on :(\d+)/.exec(text);
      if (m) done(Number(m[1]));
    };
    child.stdout?.on('data', onData);
    child.stderr?.on('data', onData);
    void exit.then(() => done(null));
  });
}

async function stop(s: Started): Promise<number | null> {
  if (s.child.exitCode === null) s.child.kill('SIGTERM');
  return s.exit;
}

describe.skipIf(!built)('a built server with FOLIO_DEMO=1', { timeout: 60_000 }, () => {
  const dirs: string[] = [];
  const dir = (): string => {
    const d = mkdtempSync(join(tmpdir(), 'folio-demo-start-'));
    dirs.push(d);
    return d;
  };
  afterAll(() => {
    for (const d of dirs) rmSync(d, { recursive: true, force: true });
  });

  it('starts installed with the demo content, then a second start adds nothing', async () => {
    const data = dir();
    const first = await start(data);
    try {
      expect(first.port, first.output()).not.toBeNull();
      const base = `http://127.0.0.1:${first.port}`;
      const status = (await (await fetch(`${base}/api/v1/install/status`)).json()) as { installed: boolean };
      expect(status.installed).toBe(true);
      expect(existsSync(join(data, 'setup-code.txt'))).toBe(false);
      expect(first.output()).toContain('demo content added');
      expect(first.output()).not.toContain('setup code');
      expect(first.output()).not.toContain(TEST_DEMO_PASSWORD);

      const login = await fetch(`${base}/api/v1/auth/login`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: base },
        body: JSON.stringify({ login: 'demo', password: TEST_DEMO_PASSWORD }),
      });
      expect(login.status).toBe(200);
      const cookie = (login.headers.get('set-cookie') ?? '').split(';')[0] ?? '';
      const pages = await fetch(`${base}/api/v1/posts?type=page`, { headers: { cookie } });
      const body = (await pages.json()) as { items: Array<{ title: string; link: string }> };
      expect(body.items.map((p) => p.title).sort()).toEqual(['About us', 'Home', 'Journal', 'Visit us']);
      // site_url took the port the server got, not the 0 it was given.
      for (const page of body.items) expect(page.link.startsWith(`${base}/`), page.link).toBe(true);
    } finally {
      expect(await stop(first)).toBe(0);
    }

    const second = await start(data);
    try {
      expect(second.port, second.output()).not.toBeNull();
      expect(second.output()).toContain('the site has users already');
      expect(second.output()).not.toContain('demo content added');
    } finally {
      await stop(second);
    }
  });

  it('stops with a clear line when the demo password is refused', async () => {
    const data = dir();
    const s = await start(data, { FOLIO_DEMO_PASSWORD: 'qwertyuiop' });
    expect(s.port).toBeNull();
    expect(await s.exit).toBe(1);
    expect(s.output()).toContain('The demo seed failed: FOLIO_DEMO_PASSWORD is not accepted as a password (too common)');
  });
});
