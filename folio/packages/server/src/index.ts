// Server entry (PLAN 15.5): config, data folders, database and migrations, runtime, setup code, listen, and the
// shutdown sequence. Steps for later phases (a pending restore, themes and plugins) say so in the log.
import { accessSync, chmodSync, constants, mkdirSync, readdirSync } from 'node:fs';
import type { Server } from 'node:http';
import { BlockRegistry } from '@folio/shared/registry';
import { registerCoreBlocks } from '@folio/shared/blocks';
import { createApp } from './app.js';
import { ensureSetupCode } from './auth/setup-code.js';
import { ConfigError, loadConfig, type Config } from './config.js';
import { MigrationError, migrate } from './db/migrate.js';
import { openDatabase } from './db/open.js';
import { ensureSiteSecret, setOption } from './db/options.js';
import { CatalogError, initI18n } from './i18n/catalogs.js';
import { createLogger, type Logger } from './log.js';
import { dataFolders, dataPaths, restrictUmask, type DataPaths } from './paths.js';
import { doAction } from './runtime/hooks.js';
import { describeSeedError, seedDemoAtStart } from './runtime/demo.js';
import { applyServerTimeouts } from './runtime/http-server.js';
import { readSafeMode, setSafeMode } from './runtime/safe-mode.js';
import { initRuntime, startRuntime, stopRuntime } from './runtime/start.js';
import { reportFinishedUpdate } from './updates/status.js';

/** How long open requests may run after a stop signal (15.5). */
const DRAIN_MS = 10_000;

function readConfig(): Config {
  try {
    return loadConfig();
  } catch (err) {
    if (err instanceof ConfigError) {
      for (const problem of err.problems) process.stderr.write(`${problem}\n`);
      process.exit(1);
    }
    throw err;
  }
}

/** Step 1: every folder of 3.1 exists, `privacy/` is 700 and /data is writable. */
function prepareDataDir(paths: DataPaths, log: Logger): void {
  try {
    mkdirSync(paths.root, { recursive: true });
    accessSync(paths.root, constants.W_OK);
    for (const dir of dataFolders(paths)) mkdirSync(dir, { recursive: true, mode: dir === paths.privacy ? 0o700 : 0o755 });
    chmodSync(paths.privacy, 0o700);
  } catch (err) {
    log.error('The data directory is not writable. Give uid 1000 ownership of it.', {
      dir: paths.root,
      error: err instanceof Error ? err.message : String(err),
    });
    process.exit(1);
  }
}

function hasEntries(dir: string): boolean {
  try {
    return readdirSync(dir).length > 0;
  } catch (_e) {
    return false;
  }
}

/** The site's origin as people type it: the public URL, else the listen host and port. */
function siteOrigin(config: Config, port = config.port): string {
  if (config.publicUrl) return config.publicUrl;
  const host = config.host === '0.0.0.0' || config.host === '::' ? 'localhost' : config.host;
  return `http://${host.includes(':') ? `[${host}]` : host}:${port}`;
}

/** The address people type for the wizard. */
function installUrl(config: Config): string {
  return `${siteOrigin(config)}/install`;
}

async function main(): Promise<void> {
  const config = readConfig();
  const log = createLogger({ level: config.logLevel, format: config.logFormat });
  const paths = dataPaths(config.dataDir);

  restrictUmask();
  prepareDataDir(paths, log);
  const safe = readSafeMode(config, paths);
  setSafeMode(safe);
  if (safe) log.warn('Safe mode is on: no plugins load and the base theme is used', { source: safe });
  if (hasEntries(paths.restorePending)) {
    log.warn('A restore is waiting in restore-pending/, but restores are applied only from P2 on; it was left untouched');
  }

  const db = openDatabase(paths.db);
  try {
    const result = await migrate(db, { backupsDir: paths.backups, folioVersion: config.version, log });
    if (result.applied.length > 0) log.info('database migrated', { from: result.from, to: result.to, snapshot: result.snapshot });
  } catch (err) {
    if (err instanceof MigrationError) {
      log.error(err.message, { migration: err.migration, snapshot: err.snapshot });
      db.close();
      process.exit(err.exitCode);
    }
    throw err;
  }
  ensureSiteSecret(db);

  try {
    initI18n({ db, log, dataDir: config.dataDir });
  } catch (err) {
    if (err instanceof CatalogError) {
      log.error(err.message);
      process.exit(1);
    }
    throw err;
  }
  initRuntime({ db, config, log });

  // Step 6: themes and plugins load from P1 and P3; app.init fires either way.
  await doAction('app.init', {});
  const registry = new BlockRegistry();
  registerCoreBlocks(registry);
  const app = createApp({ db, config, log, registry });

  // Step 7. With FOLIO_DEMO=1 and no user yet, the demo site is seeded in place of the wizard (15.4, 16.3), so no
  // setup code is made. A failed seed stops the server: the site would be half made.
  let demoSeeded = false;
  try {
    demoSeeded = (await seedDemoAtStart({ db, config, log: log.child({ area: 'demo' }) })) !== null;
  } catch (err) {
    log.error(`The demo seed failed: ${describeSeedError(err)}. Delete the data directory before the next start.`);
    db.close();
    process.exit(1);
  }
  ensureSetupCode(db, paths.setupCodeFile, { log, installUrl: installUrl(config) });

  const server: Server = app.listen(config.port, config.host, (error?: Error) => {
    if (error) {
      log.error('could not listen', { port: config.port, error: error.message });
      process.exit(1);
    }
    // The bound port, which differs from config.port with FOLIO_PORT=0.
    const address = server.address();
    const port = typeof address === 'object' && address !== null ? address.port : config.port;
    log.info(`Folio ${config.version} listening on :${port}`);
    // The demo seed ran before the port was known; with FOLIO_PORT=0 its site_url gets the real one now.
    if (demoSeeded && config.port === 0 && !config.publicUrl) setOption(db, 'site_url', siteOrigin(config, port), { silent: true });
    void (async () => {
      await doAction('app.ready', { port });
      startRuntime();
      await reportFinishedUpdate(db, paths.update, log);
    })().catch((err: unknown) => log.error('start failed after listen', { error: err instanceof Error ? err.stack : String(err) }));
  });
  // Idle connections stay open for 65 s instead of Node's 5 s, so a client or proxy reusing one does not get a reset.
  applyServerTimeouts(server);

  let stopping = false;
  const stop = (signal: string): void => {
    if (stopping) {
      log.warn('second stop signal: exiting now', { signal });
      process.exit(1);
    }
    stopping = true;
    log.info('stopping', { signal });
    const drained = new Promise<void>((resolve) => {
      server.close(() => resolve());
      setTimeout(() => {
        server.closeAllConnections();
        resolve();
      }, DRAIN_MS).unref();
    });
    void (async () => {
      await drained;
      await stopRuntime(5000);
      await doAction('app.shutdown', {});
      try {
        db.pragma('wal_checkpoint(TRUNCATE)');
      } catch (err) {
        log.warn('checkpoint at shutdown failed', { error: err instanceof Error ? err.message : String(err) });
      }
      db.close();
      process.exit(0);
    })();
  };
  process.on('SIGTERM', () => stop('SIGTERM'));
  process.on('SIGINT', () => stop('SIGINT'));
  process.on('unhandledRejection', (reason) => {
    log.error('unhandled rejection', { error: reason instanceof Error ? reason.stack : String(reason) });
  });
}

await main();
