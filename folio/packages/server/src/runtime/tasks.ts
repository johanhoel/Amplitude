// Scheduled tasks (PLAN 13.10, 9.11). A tick every 30 s (and one at start) runs the due rows of `tasks` one at a
// time with a 5 min timeout. Rows belong to `core` or a plugin; a row whose owner registered no handler (an
// inactive plugin) is kept and not run. A failure records the error and retries with backoff, never later than the
// next regular run; site health reports a task that failed three times in a row.
import type { Database } from 'better-sqlite3';
import { silentLogger, type Logger } from '../log.js';

/** `every:<seconds>` (at least 60), `daily:HH:MM` or `weekly:<1-7>:HH:MM` (1 is Monday) in the site timezone. */
export type Schedule = string;

export interface TaskContext {
  /** Aborted when the task times out or the server shuts down. */
  signal: AbortSignal;
  log: Logger;
  /** The tick time in ms. */
  now: number;
}

/** A recurring task. Plugins pass `api.tasks.schedule(name, schedule, fn)`, which becomes this with the plugin id. */
export interface TaskDef {
  /** Core tasks are `core.<name>`; plugin tasks are named freely within their owner. */
  name: string;
  schedule: Schedule;
  run(ctx: TaskContext): Promise<void>;
}

export interface TaskState {
  owner: string;
  name: string;
  schedule: string;
  nextRunAt: number;
  lastRunAt: number | null;
  lastStatus: 'ok' | 'error' | 'timeout' | null;
  lastError: string | null;
  /** Failures in a row since the last success (kept in memory). */
  failures: number;
  registered: boolean;
}

export const TICK_MS = 30_000;
export const TASK_TIMEOUT_MS = 5 * 60_000;
/** Retry delays after a failure, in order; the last one repeats (capped by the next regular run). */
export const RETRY_DELAYS_MS: readonly number[] = [60_000, 5 * 60_000, 15 * 60_000, 60 * 60_000];

type ParsedSchedule =
  | { kind: 'every'; seconds: number }
  | { kind: 'daily'; hour: number; minute: number }
  | { kind: 'weekly'; weekday: number; hour: number; minute: number };

const SCHEDULE_RE = /^(?:every:(\d+)|daily:(\d{2}):(\d{2})|weekly:([1-7]):(\d{2}):(\d{2}))$/;

/** Parses a schedule; null when it is not one of the three forms or out of range. */
export function parseSchedule(schedule: string): ParsedSchedule | null {
  const m = SCHEDULE_RE.exec(schedule);
  if (!m) return null;
  if (m[1] !== undefined) {
    const seconds = Number(m[1]);
    return seconds >= 60 ? { kind: 'every', seconds } : null;
  }
  const hour = Number(m[2] ?? m[5]);
  const minute = Number(m[3] ?? m[6]);
  if (hour > 23 || minute > 59) return null;
  if (m[4] !== undefined) return { kind: 'weekly', weekday: Number(m[4]), hour, minute };
  return { kind: 'daily', hour, minute };
}

interface WallTime {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  /** 1 Monday ... 7 Sunday. */
  weekday: number;
}

const WEEKDAYS: Record<string, number> = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 };
const formatters = new Map<string, Intl.DateTimeFormat>();

function wallTime(ms: number, timeZone: string): WallTime {
  let f = formatters.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      weekday: 'short',
    });
    formatters.set(timeZone, f);
  }
  const parts: Record<string, string> = {};
  for (const p of f.formatToParts(new Date(ms))) parts[p.type] = p.value;
  return {
    year: Number(parts['year']),
    month: Number(parts['month']),
    day: Number(parts['day']),
    hour: Number(parts['hour']),
    minute: Number(parts['minute']),
    second: Number(parts['second']),
    weekday: WEEKDAYS[parts['weekday'] ?? 'Mon'] ?? 1,
  };
}

/** The offset of `timeZone` from UTC at `ms`, in ms. */
function offsetAt(ms: number, timeZone: string): number {
  const w = wallTime(ms, timeZone);
  const asUtc = Date.UTC(w.year, w.month - 1, w.day, w.hour, w.minute, w.second);
  return asUtc - Math.floor(ms / 1000) * 1000;
}

/** The UTC ms of a wall-clock time in `timeZone` (the later instant when a DST change repeats it). */
function zonedToUtc(year: number, month: number, day: number, hour: number, minute: number, timeZone: string): number {
  const guess = Date.UTC(year, month - 1, day, hour, minute);
  const first = guess - offsetAt(guess, timeZone);
  return guess - offsetAt(first, timeZone);
}

function validZone(timeZone: string): string {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone });
    return timeZone;
  } catch (_e) {
    return 'UTC';
  }
}

/** The first run strictly after `after` (ms) for a schedule, in the given timezone. */
export function nextRun(schedule: string, after: number, timeZone = 'UTC'): number {
  const parsed = parseSchedule(schedule);
  if (!parsed) throw new Error(`Invalid task schedule "${schedule}"`);
  if (parsed.kind === 'every') return after + parsed.seconds * 1000;
  const zone = validZone(timeZone);
  const today = wallTime(after, zone);
  for (let d = 0; d <= 8; d++) {
    const date = new Date(Date.UTC(today.year, today.month - 1, today.day + d));
    const weekday = ((date.getUTCDay() + 6) % 7) + 1;
    if (parsed.kind === 'weekly' && weekday !== parsed.weekday) continue;
    const at = zonedToUtc(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate(), parsed.hour, parsed.minute, zone);
    if (at > after) return at;
  }
  // Unreachable for valid input: a daily or weekly time comes within 8 days.
  return after + 24 * 3600_000;
}

interface Handler {
  def: TaskDef;
  owner: string;
}

interface TaskRow {
  owner: string;
  name: string;
  schedule: string;
  next_run_at: number;
  running_since: number | null;
  last_run_at: number | null;
  last_status: 'ok' | 'error' | 'timeout' | null;
  last_error: string | null;
}

const handlers = new Map<string, Handler>();
const failures = new Map<string, number>();
let db: Database | null = null;
let log: Logger | null = null;
let timeZone: () => string = () => 'UTC';
let ticker: NodeJS.Timeout | null = null;
let ticking: Promise<void> | null = null;
let lastTick: number | null = null;
const running = new Set<AbortController>();

const keyOf = (owner: string, name: string): string => `${owner}\u0000${name}`;

/**
 * Connects the task runner to the database. Rows left `running` by a process that stopped are freed. `timezone`
 * returns the site timezone (option `timezone`), read at every scheduling.
 */
export function initTasks(opts: { db: Database; log: Logger; timezone?: () => string }): void {
  db = opts.db;
  log = opts.log;
  timeZone = opts.timezone ?? (() => 'UTC');
  db.prepare('UPDATE tasks SET running_since = NULL WHERE running_since IS NOT NULL').run();
}

function requireDb(): Database {
  if (!db) throw new Error('runtime/tasks.ts: initTasks() has not run');
  return db;
}

/**
 * Registers a task (3.5). The row is created on first registration; a changed schedule takes a new next run.
 * Registering the same owner and name again replaces the handler.
 */
export function registerTask(def: TaskDef & { owner: string }): void {
  if (!parseSchedule(def.schedule)) throw new Error(`Task ${def.owner}/${def.name}: invalid schedule "${def.schedule}"`);
  const d = requireDb();
  const now = Date.now();
  const row = d.prepare('SELECT schedule FROM tasks WHERE owner = ? AND name = ?').get(def.owner, def.name) as
    | { schedule: string }
    | undefined;
  if (!row) {
    d.prepare('INSERT INTO tasks (owner, name, schedule, next_run_at) VALUES (?, ?, ?, ?)').run(
      def.owner,
      def.name,
      def.schedule,
      nextRun(def.schedule, now, timeZone()),
    );
  } else if (row.schedule !== def.schedule) {
    d.prepare('UPDATE tasks SET schedule = ?, next_run_at = ? WHERE owner = ? AND name = ?').run(
      def.schedule,
      nextRun(def.schedule, now, timeZone()),
      def.owner,
      def.name,
    );
  }
  const { owner, ...rest } = def;
  handlers.set(keyOf(owner, def.name), { def: rest, owner });
}

/** Stops running an owner's tasks; their rows stay (9.4: "tasks (rows kept, not run)"). */
export function unregisterOwner(owner: string): void {
  for (const [key, h] of handlers) if (h.owner === owner) handlers.delete(key);
}

/** Removes one task's handler and row (`api.tasks.unschedule`). */
export function unregisterTask(owner: string, name: string): void {
  handlers.delete(keyOf(owner, name));
  db?.prepare('DELETE FROM tasks WHERE owner = ? AND name = ?').run(owner, name);
}

async function runOne(row: TaskRow, handler: Handler, now: number): Promise<void> {
  const d = requireDb();
  const key = keyOf(row.owner, row.name);
  const claimed = d
    .prepare('UPDATE tasks SET running_since = ? WHERE owner = ? AND name = ? AND running_since IS NULL')
    .run(now, row.owner, row.name);
  if (claimed.changes === 0) return;

  const controller = new AbortController();
  running.add(controller);
  const taskLog = (log ?? silentLogger()).child({ task: row.name, ...(row.owner === 'core' ? {} : { plugin: row.owner }) });
  let status = 'ok' as 'ok' | 'error' | 'timeout';
  let error: string | null = null;
  let timer: NodeJS.Timeout | undefined;
  try {
    await Promise.race([
      handler.def.run({ signal: controller.signal, log: taskLog, now }),
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
          status = 'timeout';
          controller.abort();
          reject(new Error(`took longer than ${TASK_TIMEOUT_MS / 60_000} minutes`));
        }, TASK_TIMEOUT_MS);
        timer.unref();
      }),
    ]);
  } catch (e) {
    if (status !== 'timeout') status = 'error';
    error = (e instanceof Error ? e.message : String(e)).slice(0, 4096);
  } finally {
    if (timer) clearTimeout(timer);
    running.delete(controller);
  }

  const finished = Date.now();
  const regular = nextRun(row.schedule, Math.max(finished, now), timeZone());
  let next = regular;
  if (status === 'ok') {
    failures.delete(key);
  } else {
    const count = (failures.get(key) ?? 0) + 1;
    failures.set(key, count);
    const delay = RETRY_DELAYS_MS[Math.min(count - 1, RETRY_DELAYS_MS.length - 1)] ?? 60_000;
    next = Math.min(regular, finished + delay);
    log?.error('scheduled task failed', {
      task: row.name,
      ...(row.owner === 'core' ? {} : { plugin: row.owner }),
      status,
      error,
      failures: count,
    });
  }
  if (!d.open) return;
  d.prepare(
    `UPDATE tasks SET running_since = NULL, last_run_at = ?, last_status = ?, last_error = ?, next_run_at = ?
     WHERE owner = ? AND name = ?`,
  ).run(now, status, error, next, row.owner, row.name);
}

/** Runs every due task one at a time (3.5). Tests call it with a chosen time. */
export async function runDueTasks(now: number = Date.now()): Promise<void> {
  const d = requireDb();
  lastTick = now;
  const rows = d
    .prepare('SELECT * FROM tasks WHERE next_run_at <= ? AND running_since IS NULL ORDER BY next_run_at, owner, name')
    .all(now) as TaskRow[];
  for (const row of rows) {
    if (!d.open) return;
    const handler = handlers.get(keyOf(row.owner, row.name));
    if (!handler) continue;
    await runOne(row, handler, now);
  }
}

function tick(): void {
  if (ticking) return;
  ticking = runDueTasks()
    .catch((e: unknown) => log?.error('task tick failed', { error: e instanceof Error ? e.message : String(e) }))
    .finally(() => {
      ticking = null;
    });
}

/** Starts the 30 s tick and runs one at once. */
export function startTaskTicker(): void {
  if (ticker) return;
  tick();
  ticker = setInterval(tick, TICK_MS);
  ticker.unref();
}

/** Stops the tick, aborts a running task and waits for the current tick to end. */
export async function stopTaskTicker(): Promise<void> {
  if (ticker) clearInterval(ticker);
  ticker = null;
  for (const c of running) c.abort();
  if (ticking) await ticking;
}

/** When the last tick ran (site health's "cron last run", 13.9). */
export function lastTickAt(): number | null {
  return lastTick;
}

/** Every task row with its in-memory failure count, for site health and tests. */
export function taskStates(): TaskState[] {
  const d = requireDb();
  const rows = d.prepare('SELECT * FROM tasks ORDER BY owner, name').all() as TaskRow[];
  return rows.map((r) => ({
    owner: r.owner,
    name: r.name,
    schedule: r.schedule,
    nextRunAt: r.next_run_at,
    lastRunAt: r.last_run_at,
    lastStatus: r.last_status,
    lastError: r.last_error,
    failures: failures.get(keyOf(r.owner, r.name)) ?? 0,
    registered: handlers.has(keyOf(r.owner, r.name)),
  }));
}

/** Forgets every handler and failure count (tests). */
export function resetTasks(): void {
  handlers.clear();
  failures.clear();
  lastTick = null;
}
