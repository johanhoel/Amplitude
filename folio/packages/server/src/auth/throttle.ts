// Login throttling (PLAN 7.6, D51) in the `login_throttle` table, so locks survive a restart. Keys:
// `ip:<addr>` (10 failures in 15 min lock the address for 15 min), `user:<login lowercased>` (from the 5th failure
// a lock of 1, 2, 4 ... up to 15 min) and `setup:<addr>` (5 setup code tries per hour). The `user:` key of an
// existing account uses its login, whether the login or the email was typed. A check that awaits (scrypt) takes
// its keys with beginAttempt first.
import type { Database } from 'better-sqlite3';

const MIN = 60_000;

export interface ThrottlePolicy {
  /** Failures counted within this window. */
  windowMs: number;
  /** Failures in the window that start a lock. */
  max: number;
  /** The lock length for the n-th failure at or past `max` (n starts at 1). */
  lockMs(over: number): number;
}

export const IP_POLICY: ThrottlePolicy = { windowMs: 15 * MIN, max: 10, lockMs: () => 15 * MIN };
export const USER_POLICY: ThrottlePolicy = {
  windowMs: 15 * MIN,
  max: 5,
  lockMs: (over) => Math.min(2 ** (over - 1), 15) * MIN,
};
export const SETUP_POLICY: ThrottlePolicy = { windowMs: 60 * MIN, max: 5, lockMs: () => 60 * MIN };

export function ipKey(ip: string): string {
  return `ip:${ip}`;
}

export function userKey(login: string): string {
  return `user:${login.trim().toLowerCase()}`;
}

export function setupKey(ip: string): string {
  return `setup:${ip}`;
}

interface Row {
  failures: number;
  window_start: number;
  locked_until: number | null;
}

/** The time a key stays locked until, or null when it is not locked. */
export function lockedUntil(db: Database, key: string, now = Date.now()): number | null {
  const row = db.prepare('SELECT locked_until FROM login_throttle WHERE key = ?').get(key) as
    | { locked_until: number | null }
    | undefined;
  return row?.locked_until != null && row.locked_until > now ? row.locked_until : null;
}

/**
 * Attempts that passed the lock test and are still being checked, per key. A password check takes tens of
 * milliseconds of scrypt, so without this a burst of parallel requests would all pass the lock test before the
 * first failure is written, and the limits of 7.6 would hold per burst instead of per request. One process serves
 * a data folder, so a count in memory sees every attempt.
 */
const running = new Map<string, number>();

/** The failures a key holds in its current window. */
function failuresIn(db: Database, key: string, policy: ThrottlePolicy, now: number): number {
  const row = db.prepare('SELECT failures, window_start FROM login_throttle WHERE key = ?').get(key) as
    | Pick<Row, 'failures' | 'window_start'>
    | undefined;
  return row && now - row.window_start < policy.windowMs ? row.failures : 0;
}

export type Attempt = { ok: true; release(): void } | { ok: false; retryAt: number };

/**
 * Reserves an attempt on every key before the slow check, in the same tick as the lock test. Refused with the time
 * to retry when a key is locked, or when its failures plus the attempts already running reach the policy's limit:
 * those running attempts then decide whether a lock starts. Call `release()` once the outcome is recorded (the
 * failure counted or the success cleared); a second call does nothing.
 */
export function beginAttempt(
  db: Database,
  keys: ReadonlyArray<readonly [key: string, policy: ThrottlePolicy]>,
  now = Date.now(),
): Attempt {
  let retryAt = 0;
  for (const [key, policy] of keys) {
    const locked = lockedUntil(db, key, now);
    if (locked !== null) {
      retryAt = Math.max(retryAt, locked);
      continue;
    }
    const busy = running.get(key) ?? 0;
    if (busy > 0 && failuresIn(db, key, policy, now) + busy >= policy.max) retryAt = Math.max(retryAt, now + 1000);
  }
  if (retryAt > 0) return { ok: false, retryAt };
  for (const [key] of keys) running.set(key, (running.get(key) ?? 0) + 1);
  let released = false;
  return {
    ok: true,
    release() {
      if (released) return;
      released = true;
      for (const [key] of keys) {
        const left = (running.get(key) ?? 1) - 1;
        if (left > 0) running.set(key, left);
        else running.delete(key);
      }
    },
  };
}

/** Counts a failure and returns the lock end when this failure starts or extends a lock. */
export function recordFailure(db: Database, key: string, policy: ThrottlePolicy, now = Date.now()): number | null {
  const row = db.prepare('SELECT failures, window_start, locked_until FROM login_throttle WHERE key = ?').get(key) as
    | Row
    | undefined;
  let failures = 1;
  let windowStart = now;
  if (row && now - row.window_start < policy.windowMs) {
    failures = row.failures + 1;
    windowStart = row.window_start;
  }
  const locked = failures >= policy.max ? now + policy.lockMs(failures - policy.max + 1) : (row?.locked_until ?? null);
  db.prepare(
    `INSERT INTO login_throttle (key, failures, window_start, locked_until) VALUES (?, ?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET failures = excluded.failures, window_start = excluded.window_start,
       locked_until = excluded.locked_until`,
  ).run(key, failures, windowStart, locked);
  return locked !== null && locked > now ? locked : null;
}

/** Forgets a key's failures (a successful login clears its `user:` key). */
export function clearFailures(db: Database, key: string): void {
  db.prepare('DELETE FROM login_throttle WHERE key = ?').run(key);
}

/** Deletes rows whose window and lock are over (task core.sessions_cleanup). */
export function purgeThrottle(db: Database, now = Date.now()): number {
  return db
    .prepare('DELETE FROM login_throttle WHERE window_start < ? AND (locked_until IS NULL OR locked_until < ?)')
    .run(now - 60 * MIN, now).changes;
}
