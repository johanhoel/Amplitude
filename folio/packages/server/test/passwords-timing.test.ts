// An unknown login costs one scrypt run, as a known one does, from the first request after a start (14.3, 14.10).
import { beforeEach, describe, expect, it, vi } from 'vitest';

const calls = vi.hoisted(() => ({ n: 0 }));

vi.mock('node:crypto', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:crypto')>();
  const counted = (...args: unknown[]): void => {
    calls.n++;
    (actual.scrypt as (...a: unknown[]) => void)(...args);
  };
  return { ...actual, default: { ...actual, scrypt: counted }, scrypt: counted };
});

const { DUMMY_HASH, hashPassword, needsRehash, verifyDummy, verifyPassword } = await import('../src/auth/passwords.js');

beforeEach(() => {
  calls.n = 0;
});

describe('dummy password check', () => {
  it('runs scrypt once on the first unknown login, like a check of a real hash', async () => {
    expect(await verifyDummy('not the password')).toBe(false);
    expect(calls.n).toBe(1);
    const stored = await hashPassword('a long passphrase here');
    calls.n = 0;
    expect(await verifyPassword('not the password', stored)).toBe(false);
    expect(calls.n).toBe(1);
  });

  it('uses the current parameters and key length', () => {
    expect(needsRehash(DUMMY_HASH)).toBe(false);
    expect(DUMMY_HASH).toMatch(/^scrypt\$32768\$8\$1\$/);
  });
});
