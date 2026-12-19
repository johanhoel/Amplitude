// One Folio server per test worker (PLAN 16.3). `test` is the worker fixture: it spawns e2e/e2e-server.mjs with
// the demo content, sets the worker's baseURL and stops the server when the worker ends. `startServer()` gives a
// spec a server of its own, for example a fresh one that is not installed yet (install specs, starter screenshots).
import { spawn, type ChildProcess } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { test as base } from '@playwright/test';

export { expect } from '@playwright/test';

const serverScript = fileURLToPath(new URL('../e2e-server.mjs', import.meta.url));

/** How long a server may take to answer /healthz, and to stop. */
const START_TIMEOUT_MS = 60_000;
const STOP_TIMEOUT_MS = 30_000;

/**
 * FOLIO_DEMO_PASSWORD for the demo servers: every demo account has it (15.4). A test value for a throwaway
 * server, never a real one.
 */
export const DEMO_PASSWORD = 'birch-brook-demo-2026';

export interface ServerOptions {
  /** Start with FOLIO_DEMO=1: the demo site, installed, with one account per role. */
  demo: boolean;
  /** FOLIO_DEMO_PASSWORD; default DEMO_PASSWORD. Used with `demo` only. */
  password?: string;
  /** Extra FOLIO_* variables or TZ, such as `{FOLIO_ALLOW_PRIVATE_WEBHOOKS: '1'}`. */
  env?: Record<string, string>;
  /** Start the server's clock at this time, such as FIXED_TIME (e2e-server.mjs --clock). Default: the real clock. */
  clock?: string;
}

/** What e2e-server.mjs prints once the server answers. */
interface ReadyLine {
  url: string;
  dataDir: string;
  setupCodeFile: string | null;
  installed: boolean;
  log: string;
}

export interface FolioServer {
  /** `http://127.0.0.1:<port>`, no trailing slash. */
  url: string;
  /** The server's FOLIO_DATA_DIR, deleted when it stops. */
  dataDir: string;
  /** The server's log file (JSON lines). */
  logFile: string;
  /** True when the site was installed at start (a demo server). */
  installed: boolean;
  /** The demo password, or null for a server without demo content. */
  password: string | null;
  /** The setup code from /data/setup-code.txt, as the log shows it (`K7M2-Q9XD-4P`). */
  setupCode(): Promise<string>;
  /** Stops the server and deletes its data folder. */
  stop(): Promise<void>;
}

function waitForReady(child: ChildProcess): Promise<ReadyLine> {
  return new Promise((resolve, reject) => {
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGTERM');
      reject(new Error(`e2e-server.mjs did not start within ${START_TIMEOUT_MS / 1000} s\n${err}`));
    }, START_TIMEOUT_MS);
    child.stderr?.on('data', (chunk: Buffer) => {
      err += chunk.toString();
    });
    child.stdout?.on('data', (chunk: Buffer) => {
      out += chunk.toString();
      const end = out.indexOf('\n');
      if (end < 0) return;
      clearTimeout(timer);
      try {
        resolve(JSON.parse(out.slice(0, end)) as ReadyLine);
      } catch (e) {
        reject(new Error(`e2e-server.mjs printed something other than its ready line: ${out.slice(0, end)} (${String(e)})`));
      }
    });
    child.once('exit', (code, signal) => {
      clearTimeout(timer);
      reject(new Error(`e2e-server.mjs exited before it was ready (code ${code}, signal ${signal})\n${err}`));
    });
  });
}

/** Starts e2e-server.mjs and resolves once the server answers /healthz. */
export async function startServer(opts: ServerOptions): Promise<FolioServer> {
  const password = opts.demo ? (opts.password ?? DEMO_PASSWORD) : null;
  const args = [serverScript, '--stop-on-stdin-end'];
  if (password !== null) args.push('--demo', '--password', password);
  for (const [key, value] of Object.entries(opts.env ?? {})) args.push('--env', `${key}=${value}`);
  if (opts.clock !== undefined) args.push('--clock', opts.clock);
  if (process.env['FOLIO_E2E_VERBOSE'] === '1') args.push('--verbose');

  const child = spawn(process.execPath, args, { stdio: ['pipe', 'pipe', 'pipe'] });
  // The server's own log is in its log file; with --verbose it comes through stderr as well.
  child.stderr.on('data', (chunk: Buffer) => {
    if (process.env['FOLIO_E2E_VERBOSE'] === '1') process.stderr.write(chunk);
  });
  const exited = new Promise<void>((resolve) => child.once('exit', () => resolve()));
  const ready = await waitForReady(child);

  return {
    url: ready.url,
    dataDir: ready.dataDir,
    logFile: ready.log,
    installed: ready.installed,
    password,
    async setupCode() {
      if (ready.setupCodeFile === null) throw new Error('This server is installed, so it has no setup code');
      return (await readFile(ready.setupCodeFile, 'utf8')).trim();
    },
    async stop() {
      if (child.exitCode !== null || child.signalCode !== null) return;
      child.kill('SIGTERM');
      const timer = setTimeout(() => child.kill('SIGKILL'), STOP_TIMEOUT_MS);
      await exited;
      clearTimeout(timer);
    },
  };
}

/** The worker's demo server, as specs see it. */
export interface DemoServer {
  url: string;
  password: string;
  /** The server's FOLIO_DATA_DIR, for a spec that must write what the API refuses (helpers/database.ts). */
  dataDir: string;
}

/** The worker options a project sets in playwright.config.ts. */
export interface ServerWorkerOptions {
  /** The worker's demo server starts its clock at this time; the screenshots project sets FIXED_TIME (17.1). */
  serverClock: string | undefined;
}

/**
 * The fixture every spec except the install specs uses: `import {test, expect} from '../helpers/server.js'`.
 * The demo content (packages/server/demo) arrives in P1; until then the fixture fails with that message.
 */
export const test = base.extend<Record<never, never>, { folio: DemoServer } & ServerWorkerOptions>({
  serverClock: [undefined, { scope: 'worker', option: true }],
  folio: [
    async ({ serverClock }, use) => {
      const server = await startServer({ demo: true, clock: serverClock });
      try {
        if (!server.installed || server.password === null) {
          throw new Error('The demo site (FOLIO_DEMO=1, packages/server/demo) is not implemented until P1');
        }
        await use({ url: server.url, password: server.password, dataDir: server.dataDir });
      } finally {
        await server.stop();
      }
    },
    { scope: 'worker', timeout: START_TIMEOUT_MS + STOP_TIMEOUT_MS },
  ],
  baseURL: async ({ folio }, use) => {
    await use(folio.url);
  },
});
