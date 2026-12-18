import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Database } from 'better-sqlite3';
import { migrate } from '../src/db/migrate.js';
import { openDatabase } from '../src/db/open.js';
import { memoryLogger } from '../src/log.js';
import {
  addAction,
  addFilter,
  applyFilters,
  applyFiltersOwned,
  doAction,
  hasHook,
  initHooks,
  removeOwner,
  resetHooks,
} from '../src/runtime/hooks.js';

class ValidationError extends Error {
  override readonly name = 'ValidationError';
  readonly status = 422;
}

let db: Database;
let log: ReturnType<typeof memoryLogger>;

beforeEach(async () => {
  db = openDatabase(':memory:');
  await migrate(db, { backupsDir: null, folioVersion: 'test', log: memoryLogger() });
  log = memoryLogger();
  resetHooks();
  initHooks({ log, db });
});
afterEach(() => {
  resetHooks();
  db.close();
});

describe('hooks', () => {
  it('runs filters by priority, then in registration order', async () => {
    addFilter('test.value', (v: unknown) => `${String(v)}b`, { priority: 10 });
    addFilter('test.value', (v: unknown) => `${String(v)}a`, { priority: 5 });
    addFilter('test.value', (v: unknown) => `${String(v)}c`);
    expect(await applyFilters('test.value', '')).toBe('abc');
  });

  it('names the owner of the callback that last changed the value', async () => {
    const ctx = { login: 'demo', ip: '192.168.1.20', user: null, lang: 'en' };
    expect(await applyFiltersOwned('auth.before_login', { allow: true }, ctx)).toEqual({ value: { allow: true }, owner: null });
    addFilter('auth.before_login', () => ({ allow: false, code: 'blocked', message: 'login.blocked' }), { owner: 'security' });
    addFilter('auth.before_login', (v) => v, { owner: 'passes-through', priority: 20 });
    expect(await applyFiltersOwned('auth.before_login', { allow: true }, ctx)).toMatchObject({ value: { allow: false }, owner: 'security' });
    addFilter('auth.before_login', () => ({ allow: true }), { priority: 30 });
    expect(await applyFiltersOwned('auth.before_login', { allow: true }, ctx)).toEqual({ value: { allow: true }, owner: 'core' });
  });

  it('passes the context and awaits async callbacks', async () => {
    addFilter('mail.message', async (msg, ctx) => ({ ...msg, subject: `${msg.subject} (${ctx.purpose})` }));
    const out = await applyFilters('mail.message', { to: 'a@example.com', subject: 'Hi', text: '', purpose: 'test', lang: 'en' }, { purpose: 'test' });
    expect(out.subject).toBe('Hi (test)');
  });

  it('skips a failing plugin callback, logs it and keeps it in plugin_errors', async () => {
    addFilter('test.value', () => {
      throw new Error('boom');
    }, { owner: 'broken' });
    addFilter('test.value', (v: unknown) => Number(v) + 1, { owner: 'fine', priority: 20 });
    expect(await applyFilters('test.value', 1)).toBe(2);
    const rows = db.prepare('SELECT plugin_id, hook, message FROM plugin_errors').all();
    expect(rows).toEqual([{ plugin_id: 'broken', hook: 'test.value', message: 'boom' }]);
    expect(log.records.some((r) => r['level'] === 'error' && r['plugin'] === 'broken')).toBe(true);
  });

  it('keeps the last 50 errors per plugin', async () => {
    addAction('test.event', () => {
      throw new Error('again');
    }, { owner: 'noisy' });
    for (let i = 0; i < 55; i++) await doAction('test.event', {});
    const { n } = db.prepare("SELECT COUNT(*) AS n FROM plugin_errors WHERE plugin_id = 'noisy'").get() as { n: number };
    expect(n).toBe(50);
  });

  it('lets a ValidationError from post.before_save reject the save', async () => {
    addFilter('post.before_save', () => {
      throw new ValidationError('plugin.forms.bad');
    }, { owner: 'forms' });
    await expect(applyFilters('post.before_save', {} as never, {} as never)).rejects.toThrow('plugin.forms.bad');
  });

  it('rethrows every error in strict mode', async () => {
    addFilter('test.value', () => {
      throw new Error('strict');
    }, { owner: 'p' });
    await expect(applyFilters('test.value', 1, undefined, { strict: true })).rejects.toThrow('strict');
  });

  it('runs every action callback even when one fails', async () => {
    const seen: string[] = [];
    addAction('test.event', () => {
      seen.push('first');
      throw new Error('x');
    }, { owner: 'a' });
    addAction('test.event', () => {
      seen.push('second');
    }, { owner: 'b' });
    await doAction('test.event', {});
    expect(seen).toEqual(['first', 'second']);
  });

  it('removes an owner and a single callback', async () => {
    const remove = addFilter('test.value', (v: unknown) => `${String(v)}1`, { owner: 'one' });
    addFilter('test.value', (v: unknown) => `${String(v)}2`, { owner: 'two' });
    removeOwner('two');
    expect(await applyFilters('test.value', '')).toBe('1');
    remove();
    expect(await applyFilters('test.value', '')).toBe('');
    expect(hasHook('test.value')).toBe(false);
  });
});
