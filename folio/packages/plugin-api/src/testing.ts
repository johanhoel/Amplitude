// @folio/plugin-api/testing (PLAN 9.13): the kit plugin tests use. The types are final; the kit itself is built in
// P3 (18.6), and until then both functions throw.
import type { Role } from '@folio/shared/caps';
import type { SentMailMessage, User } from '@folio/shared/hooks';
import type supertest from 'supertest';
import type { PluginApi, PluginDatabase } from './api.js';
import type { EraserDef, ExporterDef, TextActionDef } from './services.js';

export interface TestApiOptions {
  /** The plugin's id; its manifest, migrations and i18n files come from plugins/<id>/. */
  id: string;
  /** Stored settings, merged over the manifest defaults as api.settings.get() does. */
  settings?: Record<string, unknown>;
  /** Start time of the fake clock in ms; default the real time of the call. */
  now?: number;
}

/** The fake clock behind Date.now() for the api object, tasks and TTLs. */
export interface FakeClock {
  now(): number;
  set(ms: number): void;
  advance(ms: number): void;
}

/** A webhook event the plugin emitted through api.webhooks.emit. */
export interface EmittedWebhook {
  name: string;
  payload: unknown;
}

/**
 * A real PluginApi over an in-memory database with core schema and the plugin's migrations applied, plus what
 * tests inspect: the mail sent through the capturing transport, the fake clock, emitted webhook events and the
 * registered privacy exporters, erasers and text actions, which a test can call directly. `http.fetch` reaches
 * 127.0.0.1 only, so tests run fake providers on port 0.
 */
export interface TestKit extends Omit<PluginApi, 'webhooks' | 'privacy' | 'editor'> {
  webhooks: PluginApi['webhooks'] & { emitted: EmittedWebhook[] };
  privacy: PluginApi['privacy'] & { exporters: ExporterDef[]; erasers: EraserDef[] };
  editor: PluginApi['editor'] & { textActions: TextActionDef[] };
  mailbox: SentMailMessage[];
  clock: FakeClock;
  /** Closes the database. */
  close(): void;
}

export type TestAgent = supertest.Agent;

export interface TestAppOptions {
  /** Ids of plugins to activate, in order. */
  plugins: string[];
  /** Runs after install, before the plugins activate. */
  seed?(db: PluginDatabase): void | Promise<void>;
}

/** A logged-in agent: requests carry the session cookie; send `csrf` as X-Folio-CSRF on writes. */
export interface LoggedInAgent {
  agent: TestAgent;
  user: User;
  csrf: string;
}

/** The whole server on a temp data directory with the given plugins active. */
export interface TestApp {
  /** Anonymous. */
  agent: TestAgent;
  /** A new agent with a session for a user of that role, created on first use. */
  loginAs(role: Role): Promise<LoggedInAgent>;
  dataDir: string;
  /** Stops the server and deletes the data directory. */
  close(): Promise<void>;
}

export async function createTestApi(_options: TestApiOptions): Promise<TestKit> {
  throw new Error('createTestApi is not implemented until P3');
}

export async function createTestApp(_options: TestAppOptions): Promise<TestApp> {
  throw new Error('createTestApp is not implemented until P3');
}
