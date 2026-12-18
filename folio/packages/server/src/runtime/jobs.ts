// Jobs (PLAN 13.10, 9.11, D67): one-off work with progress in the `jobs` table, run in this process. The `default`
// lane runs one job at a time; the `webhooks` lane runs up to 4 beside it. A job with `run_after` starts no
// earlier than that time. Jobs left `running` by a stopped process become `failed` ("interrupted") at start.
import type { Database } from 'better-sqlite3';
import type { JobContext, JobHandler } from '@folio/plugin-api';
import type { Job, JobStatus } from '@folio/shared/hooks';
import { getUserById } from '../auth/users.js';
import type { Logger } from '../log.js';
import { doAction } from './hooks.js';

export type { JobContext, JobHandler };

export type JobLane = 'default' | 'webhooks';

export interface StartJobOptions {
  userId: number | null;
  lang: string;
  lane?: JobLane;
  /** Not started before this time (ms). */
  runAfter?: number;
}

/** `GET /api/v1/jobs/:id` (7.4) plus what the route checks and the admin may show. */
export interface JobDetails extends Job {
  lane: JobLane;
  createdBy: number | null;
  createdAt: number;
  startedAt: number | null;
  finishedAt: number | null;
  runAfter: number | null;
  cancelRequested: boolean;
}

export const LANE_LIMITS: Readonly<Record<JobLane, number>> = { default: 1, webhooks: 4 };
/** Log lines kept per job. */
export const JOB_LOG_LINES = 200;
/** How often the runner looks for jobs whose run_after has come. */
export const POLL_MS = 5000;

interface Kind {
  handler: JobHandler;
  owner: string;
}

interface JobRow {
  id: number;
  owner: string;
  kind: string;
  status: JobStatus;
  progress: number;
  total: number;
  message: string;
  payload: string;
  result: string | null;
  log: string;
  cancel_requested: number;
  run_after: number | null;
  lane: JobLane;
  created_by: number | null;
  created_at: number;
  started_at: number | null;
  finished_at: number | null;
}

/** The stored payload: the handler's input and the language of the person who started it. */
interface Envelope {
  input: unknown;
  lang: string;
}

const kinds = new Map<string, Kind>();
const running = new Map<number, { controller: AbortController; lane: JobLane; done: Promise<void> }>();
let db: Database | null = null;
let log: Logger | null = null;
let poller: NodeJS.Timeout | null = null;
let accepting = false;
let kickPending = false;

function parse(text: string | null, fallback: unknown): unknown {
  if (text === null) return fallback;
  try {
    return JSON.parse(text);
  } catch (_e) {
    return fallback;
  }
}

/** Connects the runner to the database and fails jobs a stopped process left `running` (9.11). */
export function initJobs(opts: { db: Database; log: Logger }): void {
  db = opts.db;
  log = opts.log;
  const now = Date.now();
  db.prepare(
    `UPDATE jobs SET status = 'failed', message = 'interrupted', finished_at = ? WHERE status = 'running'`,
  ).run(now);
}

function requireDb(): Database {
  if (!db) throw new Error('runtime/jobs.ts: initJobs() has not run');
  return db;
}

/** Registers the handler of a job kind (`core.<name>` or `<plugin>.<name>`). The owner defaults to `core`. */
export function registerJobKind(kind: string, handler: JobHandler, owner = 'core'): void {
  if (!/^[a-z0-9][a-z0-9_-]*\.[a-z0-9][a-z0-9_.-]*$/.test(kind)) throw new Error(`Invalid job kind "${kind}"`);
  kinds.set(kind, { handler, owner });
}

/** Removes an owner's job kinds; queued jobs of those kinds stay queued and run again after reactivation. */
export function unregisterOwner(owner: string): void {
  for (const [kind, k] of kinds) if (k.owner === owner) kinds.delete(kind);
}

/** Queues a job and returns its id (3.5). It starts after the current transaction commits. */
export function startJob(kind: string, input: unknown, opts: StartJobOptions): number {
  const k = kinds.get(kind);
  if (!k) throw new Error(`Unknown job kind "${kind}"`);
  const lane = opts.lane ?? 'default';
  const envelope: Envelope = { input: input ?? null, lang: opts.lang };
  const info = requireDb()
    .prepare(
      `INSERT INTO jobs (owner, kind, status, payload, run_after, lane, created_by, created_at)
       VALUES (?, ?, 'queued', ?, ?, ?, ?, ?)`,
    )
    .run(k.owner, kind, JSON.stringify(envelope), opts.runAfter ?? null, lane, opts.userId, Date.now());
  kick();
  return Number(info.lastInsertRowid);
}

function toDetails(row: JobRow): JobDetails {
  const logLines = parse(row.log, []);
  return {
    id: row.id,
    owner: row.owner,
    kind: row.kind,
    status: row.status,
    progress: row.progress,
    total: row.total,
    message: row.message,
    result: parse(row.result, null),
    log: Array.isArray(logLines) ? logLines.filter((l): l is string => typeof l === 'string') : [],
    lane: row.lane,
    createdBy: row.created_by,
    createdAt: row.created_at,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
    runAfter: row.run_after,
    cancelRequested: row.cancel_requested === 1,
  };
}

/** One job, or undefined. */
export function getJob(id: number): JobDetails | undefined {
  const row = requireDb().prepare('SELECT * FROM jobs WHERE id = ?').get(id) as JobRow | undefined;
  return row ? toDetails(row) : undefined;
}

/**
 * Cancels a job (3.5): a queued job becomes `cancelled` at once; a running job's signal is aborted and it becomes
 * `cancelled` when its handler returns. False when the job is unknown or already finished.
 */
export function cancelJob(id: number): boolean {
  const d = requireDb();
  const row = d.prepare('SELECT status FROM jobs WHERE id = ?').get(id) as { status: JobStatus } | undefined;
  if (!row) return false;
  if (row.status === 'queued') {
    d.prepare(
      `UPDATE jobs SET status = 'cancelled', cancel_requested = 1, finished_at = ? WHERE id = ? AND status = 'queued'`,
    ).run(Date.now(), id);
    return true;
  }
  if (row.status !== 'running') return false;
  d.prepare('UPDATE jobs SET cancel_requested = 1 WHERE id = ?').run(id);
  running.get(id)?.controller.abort();
  return true;
}

function runningIn(lane: JobLane): number {
  let n = 0;
  for (const r of running.values()) if (r.lane === lane) n++;
  return n;
}

function pick(lane: JobLane, now: number): JobRow[] {
  const free = LANE_LIMITS[lane] - runningIn(lane);
  if (free <= 0) return [];
  const rows = requireDb()
    .prepare(
      `SELECT * FROM jobs WHERE lane = ? AND status = 'queued' AND (run_after IS NULL OR run_after <= ?)
       ORDER BY COALESCE(run_after, created_at), id LIMIT 100`,
    )
    .all(lane, now) as JobRow[];
  return rows.filter((r) => kinds.has(r.kind) && !running.has(r.id)).slice(0, free);
}

/** Starts what can start now. Called after startJob, after a job ends and by the poller. */
export function runDueJobs(now: number = Date.now()): void {
  if (!accepting || !db?.open) return;
  for (const lane of Object.keys(LANE_LIMITS) as JobLane[]) {
    for (const row of pick(lane, now)) launch(row);
  }
}

function kick(): void {
  if (!accepting || kickPending) return;
  kickPending = true;
  setImmediate(() => {
    kickPending = false;
    runDueJobs();
  });
}

function launch(row: JobRow): void {
  const d = requireDb();
  const kind = kinds.get(row.kind);
  if (!kind) return;
  const claimed = d
    .prepare(`UPDATE jobs SET status = 'running', started_at = ? WHERE id = ? AND status = 'queued'`)
    .run(Date.now(), row.id);
  if (claimed.changes === 0) return;
  const controller = new AbortController();
  const done = execute(row, kind, controller).finally(() => {
    running.delete(row.id);
    kick();
  });
  running.set(row.id, { controller, lane: row.lane, done });
}

async function execute(row: JobRow, kind: Kind, controller: AbortController): Promise<void> {
  const d = requireDb();
  const envelope = parse(row.payload, {}) as Partial<Envelope>;
  const lines: string[] = [];
  const user = row.created_by !== null ? (getUserById(d, row.created_by) ?? null) : null;
  const ctx: JobContext = {
    progress(done, total, message) {
      if (!d.open) return;
      d.prepare(
        'UPDATE jobs SET progress = ?, total = COALESCE(?, total), message = COALESCE(?, message) WHERE id = ?',
      ).run(Math.max(0, Math.floor(done)), total === undefined ? null : Math.max(0, Math.floor(total)), message ?? null, row.id);
    },
    log(line) {
      lines.push(String(line));
      if (lines.length > JOB_LOG_LINES) lines.splice(0, lines.length - JOB_LOG_LINES);
      if (d.open) d.prepare('UPDATE jobs SET log = ? WHERE id = ?').run(JSON.stringify(lines), row.id);
    },
    signal: controller.signal,
    user,
    lang: typeof envelope.lang === 'string' ? envelope.lang : 'en',
  };

  let status: JobStatus = 'done';
  let result: unknown = null;
  let message: string | null = null;
  try {
    result = await kind.handler(envelope.input ?? null, ctx);
    if (controller.signal.aborted) status = 'cancelled';
  } catch (e) {
    status = controller.signal.aborted ? 'cancelled' : 'failed';
    message = (e instanceof Error ? e.message : String(e)).slice(0, 2000);
    if (status === 'failed') log?.error('job failed', { jobId: row.id, kind: row.kind, error: message });
  }
  if (!d.open) return;
  const cancelRequested = (d.prepare('SELECT cancel_requested FROM jobs WHERE id = ?').get(row.id) as { cancel_requested: number } | undefined)
    ?.cancel_requested;
  if (cancelRequested === 1 && status === 'done') status = 'cancelled';
  if (!accepting && status !== 'done') {
    status = 'failed';
    message = 'interrupted';
  }
  let resultJson: string | null = null;
  try {
    resultJson = result === undefined ? null : JSON.stringify(result);
  } catch (_e) {
    resultJson = null;
  }
  d.prepare(
    'UPDATE jobs SET status = ?, result = ?, message = COALESCE(?, message), finished_at = ? WHERE id = ?',
  ).run(status, resultJson, message, Date.now(), row.id);
  const job = getJob(row.id);
  if (job) {
    const { lane: _lane, createdBy: _c, createdAt: _ca, startedAt: _s, finishedAt: _f, runAfter: _r, cancelRequested: _x, ...plain } = job;
    await doAction('job.finished', { job: plain });
  }
}

/** Starts the runner: due jobs now, then a poll every 5 s for run_after times. */
export function startJobRunner(): void {
  accepting = true;
  runDueJobs();
  if (!poller) {
    poller = setInterval(() => runDueJobs(), POLL_MS);
    poller.unref();
  }
}

/**
 * Stops the runner (15.5 shutdown): no new job starts, running jobs' signals abort, and a job that does not
 * finish within `graceMs` is marked `failed` with "interrupted".
 */
export async function stopJobRunner(graceMs = 5000): Promise<void> {
  accepting = false;
  if (poller) clearInterval(poller);
  poller = null;
  const pending = [...running.entries()];
  for (const [, r] of pending) r.controller.abort();
  let timer: NodeJS.Timeout | undefined;
  await Promise.race([
    Promise.allSettled(pending.map(([, r]) => r.done)),
    new Promise<void>((resolve) => {
      timer = setTimeout(resolve, graceMs);
    }),
  ]);
  if (timer) clearTimeout(timer);
  if (db?.open) {
    for (const [id] of running) {
      db.prepare(`UPDATE jobs SET status = 'failed', message = 'interrupted', finished_at = ? WHERE id = ? AND status = 'running'`).run(
        Date.now(),
        id,
      );
    }
  }
}

/** Resolves when no job is running and none is due (tests). */
export async function waitForIdle(timeoutMs = 5000): Promise<void> {
  const until = Date.now() + timeoutMs;
  for (;;) {
    runDueJobs();
    if (running.size === 0 && pick('default', Date.now()).length === 0 && pick('webhooks', Date.now()).length === 0) return;
    if (Date.now() > until) throw new Error('jobs did not finish in time');
    await Promise.allSettled([...running.values()].map((r) => r.done));
    await new Promise((r) => setImmediate(r));
  }
}

/** Forgets every kind (tests). */
export function resetJobs(): void {
  kinds.clear();
  accepting = false;
  if (poller) clearInterval(poller);
  poller = null;
}
