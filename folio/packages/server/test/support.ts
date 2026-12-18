// Test helpers: a migrated site in a temporary data directory, with the runtime wired and the app built.
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Database } from 'better-sqlite3';
import type { Express } from 'express';
import request from 'supertest';
import type { User } from '@folio/shared/hooks';
import { BlockRegistry } from '@folio/shared/registry';
import { createApp } from '../src/app.js';
import { resetChallenges } from '../src/auth/challenges.js';
import { loadConfig, type Config } from '../src/config.js';
import { migrate } from '../src/db/migrate.js';
import { openDatabase } from '../src/db/open.js';
import { ensureSiteSecret } from '../src/db/options.js';
import { performInstall } from '../src/install/wizard.js';
import { memoryLogger } from '../src/log.js';
import { dataFolders, dataPaths, type DataPaths } from '../src/paths.js';
import { resetHooks } from '../src/runtime/hooks.js';
import { resetJobs } from '../src/runtime/jobs.js';
import { resetMail } from '../src/runtime/mail.js';
import { initRuntime } from '../src/runtime/start.js';
import { resetTasks } from '../src/runtime/tasks.js';

export const ADMIN_PASSWORD = 'correct horse battery staple';

export interface TestSite {
  dir: string;
  paths: DataPaths;
  config: Config;
  db: Database;
  log: ReturnType<typeof memoryLogger>;
  app: Express;
  close(): void;
}

export function tempDir(): string {
  return mkdtempSync(join(tmpdir(), 'folio-test-'));
}

/** A fresh, migrated, not yet installed site. `env` adds FOLIO_* variables. */
export async function makeSite(env: Record<string, string> = {}): Promise<TestSite> {
  const dir = tempDir();
  const config = loadConfig({ FOLIO_DATA_DIR: dir, FOLIO_LOG_LEVEL: 'error', ...env });
  const paths = dataPaths(dir);
  for (const folder of dataFolders(paths)) mkdirSync(folder, { recursive: true });
  const log = memoryLogger('debug');
  const db = openDatabase(paths.db);
  await migrate(db, { backupsDir: paths.backups, folioVersion: config.version, log });
  ensureSiteSecret(db);
  resetHooks();
  resetTasks();
  resetJobs();
  resetMail();
  resetChallenges();
  initRuntime({ db, config, log });
  const app = createApp({ db, config, log, registry: new BlockRegistry() });
  return {
    dir,
    paths,
    config,
    db,
    log,
    app,
    close() {
      if (db.open) db.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

/** Installs the site as the wizard would, with the administrator `demo`. */
export async function installSite(site: TestSite, overrides: Partial<Parameters<typeof performInstall>[1]> = {}): Promise<User> {
  return performInstall(site.db, {
    wizardLang: 'en',
    siteTitle: 'Demo Site',
    tagline: '',
    language: 'en',
    timezone: 'UTC',
    noindex: false,
    login: 'demo',
    email: 'demo@example.com',
    displayName: 'Demo Admin',
    password: ADMIN_PASSWORD,
    siteUrl: 'http://127.0.0.1',
    ...overrides,
  });
}

/** A supertest agent signed in as `login`, and the session's CSRF token. */
export async function signIn(
  site: TestSite,
  login = 'demo',
  password = ADMIN_PASSWORD,
): Promise<{ agent: ReturnType<typeof request.agent>; csrf: string }> {
  const agent = request.agent(site.app);
  const res = await agent.post('/api/v1/auth/login').send({ login, password, remember: false });
  if (res.status !== 200) throw new Error(`sign-in failed: ${res.status} ${JSON.stringify(res.body)}`);
  const session = await agent.get('/api/v1/session');
  return { agent, csrf: String(session.body.csrf) };
}

/** The value of a hidden form field in server-rendered HTML. */
export function hiddenField(html: string, name: string): string {
  const m = new RegExp(`name="${name}" value="([^"]*)"`).exec(html);
  if (!m?.[1]) throw new Error(`no hidden field ${name}`);
  return m[1];
}
