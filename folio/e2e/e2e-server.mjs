#!/usr/bin/env node
// The server the end-to-end specs talk to (PLAN 16.3). It builds nothing: it starts the built
// packages/server/dist/index.js on 127.0.0.1 with a fresh temporary FOLIO_DATA_DIR, waits until /healthz answers,
// then prints one JSON line on stdout and nothing else:
//
//   {"url":"http://127.0.0.1:41234","dataDir":"/tmp/folio-e2e-x/data","setupCodeFile":"/tmp/folio-e2e-x/data/setup-code.txt",
//    "installed":false,"log":"/tmp/folio-e2e-x/server.log"}
//
// setupCodeFile is the file the server writes the setup code to (13.2); it is null when the site is installed
// (a demo server). The server's own log goes to `log`, and to stderr as well with --verbose.
//
//   node e2e/e2e-server.mjs                                  a fresh server that is not installed
//   node e2e/e2e-server.mjs --demo --password <password>     FOLIO_DEMO=1 with FOLIO_DEMO_PASSWORD
//   node e2e/e2e-server.mjs --env FOLIO_ALLOW_PRIVATE_WEBHOOKS=1 --keep --verbose
//   node e2e/e2e-server.mjs --demo --password <password> --clock 2026-12-01T10:00:00Z
//
// --clock starts the server's clock at that time (server-clock.mjs), for the screenshots (17.1).
//
// SIGTERM or SIGINT stops the server and deletes the temporary folder, unless --keep was given. With
// --stop-on-stdin-end the end of stdin does the same: e2e/helpers/server.ts passes it, so the server stops when the
// test worker that spawned it goes away.
import { spawn } from 'node:child_process';
import { createWriteStream, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const folioRoot = fileURLToPath(new URL('..', import.meta.url));
const serverEntry = join(folioRoot, 'packages', 'server', 'dist', 'index.js');
const clockModule = new URL('server-clock.mjs', import.meta.url).href;
const adminIndex = join(folioRoot, 'packages', 'admin', 'dist', 'index.html');

const START_TIMEOUT_MS = 60_000;
const STOP_TIMEOUT_MS = 20_000;

function fail(message) {
  process.stderr.write(`e2e-server: ${message}\n`);
  process.exit(1);
}

function parseArgs(argv) {
  const opts = { demo: false, password: null, keep: false, verbose: false, stdinEnd: false, clock: null, env: {} };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const [name, inline] = arg.startsWith('--') && arg.includes('=') ? [arg.slice(0, arg.indexOf('=')), arg.slice(arg.indexOf('=') + 1)] : [arg, undefined];
    const value = () => {
      if (inline !== undefined) return inline;
      const next = argv[++i];
      if (next === undefined) fail(`${name} needs a value`);
      return next;
    };
    switch (name) {
      case '--demo':
        opts.demo = true;
        break;
      case '--password':
        opts.password = value();
        break;
      case '--keep':
        opts.keep = true;
        break;
      case '--verbose':
        opts.verbose = true;
        break;
      case '--stop-on-stdin-end':
        opts.stdinEnd = true;
        break;
      case '--clock':
        opts.clock = value();
        if (Number.isNaN(Date.parse(opts.clock))) fail(`--clock takes a time such as 2026-12-01T10:00:00Z, not "${opts.clock}"`);
        break;
      case '--env': {
        const pair = value();
        const eq = pair.indexOf('=');
        const key = eq > 0 ? pair.slice(0, eq) : '';
        // Only Folio's own variables and TZ: the port, host and data folder are this script's to choose.
        if (!/^(FOLIO_[A-Z0-9_]+|TZ)$/.test(key) || ['FOLIO_PORT', 'FOLIO_HOST', 'FOLIO_DATA_DIR'].includes(key)) {
          fail(`--env takes FOLIO_<NAME>=<value> or TZ=<zone>, not "${pair}"`);
        }
        opts.env[key] = pair.slice(eq + 1);
        break;
      }
      default:
        fail(`unknown argument "${arg}". Use --demo, --password <password>, --env KEY=VALUE, --clock <time>, --keep, --verbose, --stop-on-stdin-end`);
    }
  }
  if (opts.demo && (opts.password === null || opts.password.length < 10)) {
    fail('--demo needs --password with at least 10 characters (FOLIO_DEMO_PASSWORD, PLAN 15.4)');
  }
  return opts;
}

/** A free TCP port on 127.0.0.1. The server logs its configured port, so the port is chosen here. */
function freePort() {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.unref();
    probe.on('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const address = probe.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      probe.close(() => resolve(port));
    });
  });
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function getJson(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(2000) });
  if (!res.ok) throw new Error(`${url} answered ${res.status}`);
  return res.json();
}

function lastLines(file, count) {
  try {
    return readFileSync(file, 'utf8').trimEnd().split('\n').slice(-count).join('\n');
  } catch {
    return '(no log)';
  }
}

const opts = parseArgs(process.argv.slice(2));
if (!existsSync(serverEntry)) fail(`${serverEntry} does not exist. Run npm run build first.`);
if (!existsSync(adminIndex)) process.stderr.write(`e2e-server: ${adminIndex} is missing, so /admin answers 404. Run npm run build.\n`);

const tmp = mkdtempSync(join(tmpdir(), 'folio-e2e-'));
const dataDir = join(tmp, 'data');
const logFile = join(tmp, 'server.log');
const setupCodeFile = join(dataDir, 'setup-code.txt');
const port = await freePort();
const url = `http://127.0.0.1:${port}`;

// The test machine's own FOLIO_* settings never leak into a spec's server.
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('FOLIO_')));
Object.assign(env, {
  NODE_ENV: 'production',
  TZ: 'UTC',
  FOLIO_PORT: String(port),
  FOLIO_HOST: '127.0.0.1',
  FOLIO_DATA_DIR: dataDir,
  FOLIO_LOG_FORMAT: 'json',
  FOLIO_LOG_LEVEL: 'info',
  ...(opts.demo ? { FOLIO_DEMO: '1', FOLIO_DEMO_PASSWORD: opts.password } : {}),
  ...opts.env,
});
delete env['E2E_SERVER_CLOCK'];
if (opts.clock !== null) env['E2E_SERVER_CLOCK'] = opts.clock;

const log = createWriteStream(logFile, { flags: 'a' });
const nodeArgs = opts.clock !== null ? ['--import', clockModule, serverEntry] : [serverEntry];
const child = spawn(process.execPath, nodeArgs, { cwd: folioRoot, env, stdio: ['ignore', 'pipe', 'pipe'] });
for (const stream of [child.stdout, child.stderr]) {
  stream.on('data', (chunk) => {
    log.write(chunk);
    if (opts.verbose) process.stderr.write(chunk);
  });
}

let exited = false;
const exitedPromise = new Promise((resolve) => {
  child.on('exit', (code, signal) => {
    exited = true;
    resolve({ code, signal });
  });
});

function cleanup() {
  log.end();
  if (opts.keep) process.stderr.write(`e2e-server: kept ${tmp}\n`);
  else rmSync(tmp, { recursive: true, force: true });
}

let stopping = false;
async function stop(exitCode) {
  if (stopping) return;
  stopping = true;
  if (!exited) {
    child.kill('SIGTERM');
    const timer = setTimeout(() => child.kill('SIGKILL'), STOP_TIMEOUT_MS);
    await exitedPromise;
    clearTimeout(timer);
  }
  cleanup();
  process.exit(exitCode);
}

process.on('SIGTERM', () => void stop(0));
process.on('SIGINT', () => void stop(0));
// A test worker spawns this script with a stdin pipe; when the worker dies the pipe closes and the server stops.
if (opts.stdinEnd) {
  process.stdin.on('end', () => void stop(0));
  process.stdin.on('error', () => void stop(0));
  process.stdin.resume();
}

void exitedPromise.then(({ code, signal }) => {
  if (stopping) return;
  process.stderr.write(`e2e-server: the server exited (code ${code}, signal ${signal}). Last lines of its log:\n${lastLines(logFile, 30)}\n`);
  stopping = true;
  cleanup();
  process.exit(1);
});

// Ready: /healthz answers. The setup code file is written before the server listens (15.5 step 7).
const deadline = Date.now() + START_TIMEOUT_MS;
let installed = null;
while (installed === null) {
  if (Date.now() > deadline) {
    process.stderr.write(`e2e-server: ${url}/healthz did not answer within ${START_TIMEOUT_MS / 1000} s. Last lines of the log:\n${lastLines(logFile, 30)}\n`);
    await stop(1);
  }
  try {
    await getJson(`${url}/healthz`);
    const status = await getJson(`${url}/api/v1/install/status`);
    installed = status.installed === true;
  } catch {
    await sleep(100);
  }
}

process.stdout.write(
  `${JSON.stringify({ url, dataDir, setupCodeFile: !installed && existsSync(setupCodeFile) ? setupCodeFile : null, installed, log: logFile })}\n`,
);
