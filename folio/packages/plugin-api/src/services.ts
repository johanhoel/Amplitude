// Services a plugin registers or calls (PLAN 9.11) and the remaining types 9.6 names: logging, jobs, mail, auth
// challenges, translation providers, text actions, privacy exporters and erasers, webhook events, consent, backup
// archives and menu trees.
import type { FieldDef, FieldSchema } from '@folio/shared/fields';
import type { SentMailMessage, TextActionContext, User } from '@folio/shared/hooks';
import type { IconKey } from '@folio/shared/icons';
import type { ConsentCategory } from './assets.js';

/** 3.5, the type of api.log: one JSON line per call; `child` adds fields to every line. */
export interface Logger {
  debug(msg: string, fields?: object): void;
  info(msg: string, fields?: object): void;
  warn(msg: string, fields?: object): void;
  error(msg: string, fields?: object): void;
  child(fields: object): Logger;
}

// Jobs -----------------------------------------------------------------------------------------------------

/**
 * What a job handler gets (9.11). `message` and log lines are shown as written, so handlers translate them with
 * `api.t(key, vars, ctx.lang)`; `lang` is the admin language of the user who started the job.
 */
export interface JobContext {
  progress(done: number, total?: number, message?: string): void;
  log(line: string): void;
  signal: AbortSignal;
  /** Null when no user started the job (a task enqueued it). */
  user: User | null;
  lang: string;
}

/** The return value goes to `jobs.result`. Plugin jobs run in the `default` lane, one at a time. */
export type JobHandler = (payload: unknown, ctx: JobContext) => Promise<unknown>;

// Mail -----------------------------------------------------------------------------------------------------

/** 9.11. Core sends through the last transport registered while active. */
export interface MailTransport {
  id: string;
  /** A key in the plugin's domain. */
  label: string;
  send(m: SentMailMessage): Promise<{ messageId?: string }>;
}

/** 9.11. With no transport registered, `send` answers `not_configured`. */
export type MailResult =
  | { status: 'sent'; messageId?: string }
  | { status: 'not_configured' }
  | { status: 'failed'; error: string };

// Auth challenges ------------------------------------------------------------------------------------------

/**
 * A second step after a correct password (9.11). Core stores an `auth_challenges` row (5 min, 5 attempts), the
 * login screen renders `fields`, and `POST /api/v1/auth/challenge` calls `verify`.
 */
export interface ChallengeDef {
  id: string;
  /** A key. */
  label: string;
  appliesTo(user: User): boolean | Promise<boolean>;
  fields: Record<string, FieldSchema>;
  verify(user: User, values: Record<string, unknown>): Promise<boolean>;
}

// Translation providers ------------------------------------------------------------------------------------

export interface TranslationRequest {
  source: string;
  target: string;
  format: 'text' | 'html';
  segments: string[];
}

/** 9.11. `translate` returns one string per segment, in order. */
export interface TranslationProvider {
  id: string;
  label: string;
  /** Cached 24 h. */
  languages(): Promise<{ source: string[]; target: string[] }>;
  translate(r: TranslationRequest): Promise<string[]>;
}

// Text actions (12.15) -------------------------------------------------------------------------------------

export interface TextActionInput {
  text?: string;
  html?: string;
  mediaId?: number;
  postId?: number;
  lang: string;
  values: Record<string, unknown>;
  /** Who runs it, set by core (D69). */
  userId: number;
}

export interface TextActionOutput {
  /** Streams the suggestion to the editor as it arrives. */
  write(chunk: string): void;
  /** Aborted by Stop, a stream closed for over 60 s, deactivation and shutdown; `run` must stop then. */
  signal: AbortSignal;
}

/**
 * An Assist action in the editor (9.6, 12.15). `run` writes the suggestion through `out.write` and returns the
 * full text; it never changes content. `notice` is a key shown above the suggestion.
 */
export interface TextActionDef {
  /** '<plugin>.<name>'. */
  id: string;
  /** A key. */
  label: string;
  icon: IconKey;
  capability: string;
  contexts: TextActionContext[];
  /** Asked for in the popover before running (9.5, D69). */
  fields?: FieldDef[];
  run(input: TextActionInput, out: TextActionOutput): Promise<{ text: string; notice?: string }>;
}

/** A row of `GET /api/v1/editor/text-actions` (3.5, 7.4), label translated. */
export type TextActionInfo = Omit<TextActionDef, 'run' | 'capability'> & { owner: string };

// Privacy --------------------------------------------------------------------------------------------------

/** One group of an export: `group` and item names are keys; one inner array per row. */
export interface PrivacyGroup {
  group: string;
  items: Array<Array<{ name: string; value: string }>>;
}

/** Context of one exporter or eraser call; `page` starts at 1, 100 rows a page. */
export interface PrivacyPageCtx {
  lang: string;
  page: number;
}

/** `api.privacy.registerExporter` (9.6, D64). Each call has 10 s. */
export interface ExporterDef {
  /** '<plugin>.<name>'. */
  id: string;
  /** A key. */
  label: string;
  exporter(email: string, ctx: PrivacyPageCtx): Promise<{ groups: PrivacyGroup[]; done: boolean }>;
}

/** `api.privacy.registerEraser`. `messages` are keys; `retained` counts rows still holding personal data. */
export interface EraserDef {
  id: string;
  label: string;
  eraser(
    email: string,
    ctx: PrivacyPageCtx,
  ): Promise<{ removed: number; retained: number; messages: string[]; done: boolean }>;
}

// Webhooks and consent -------------------------------------------------------------------------------------

/** `api.webhooks.registerEvent`. The label shows in the Tools > Webhooks events checklist. */
export interface WebhookEventDef {
  /** '<plugin>.<event>'. */
  name: string;
  /** A key. */
  label: string;
}

/** `api.consent.registerManager`: the cookie consent banner's categories (9.9). */
export interface ConsentManagerDef {
  categories: ConsentCategory[];
}

/** `api.consent.record`: a row in core's consent_log with source = the plugin id. */
export interface ConsentRecord {
  email?: string;
  userId?: number;
  /** A key `consent.<name>` in the plugin's domain. */
  purpose: string;
  granted: boolean;
  policyVersion?: number;
  lang: string;
}

// Backups (core.backup) ------------------------------------------------------------------------------------

/** What `api.core.stageRestore` takes: a backup zip, or a database file with an optional uploads folder. */
export type RestoreSource = { zipFile: string } | { dbFile: string; uploadsDir?: string };

/** `folio-backup.json` at the root of a backup zip (9.11). */
export interface BackupArchiveManifest {
  format: 'folio-backup';
  version: 1;
  /** The Folio version that wrote it. */
  folio: string;
  /** The schema version. */
  schema: number;
  createdAt: number;
  siteUrl: string;
  includes: ('database' | 'uploads' | 'themes' | 'plugins')[];
  files: number;
  bytes: number;
}

// Menus ----------------------------------------------------------------------------------------------------

/** The menu_items rows of one menu as a tree (5.1). */
export interface MenuItemNode {
  id?: number;
  kind: 'custom' | 'home' | 'post' | 'term' | 'post_type_archive' | 'language_switcher';
  postGroup?: string;
  termId?: number;
  objectType?: string;
  url?: string;
  label: string;
  titleAttr: string;
  target: '' | '_blank';
  rel: string;
  classes: string;
  children: MenuItemNode[];
}
