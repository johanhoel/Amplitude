// Password hashing and rules (PLAN 14.3, D17): scrypt N=32768, r=8, p=1, a 16-byte salt and a 64-byte key, stored
// as `scrypt$32768$8$1$<salt b64>$<hash b64>`. The parameters are read from the stored string, so they can rise
// later and a login rehashes an old hash.
import { randomBytes, scrypt as scryptCb, timingSafeEqual, type ScryptOptions } from 'node:crypto';
import { readFileSync } from 'node:fs';

export const SCRYPT_N = 32768;
export const SCRYPT_R = 8;
export const SCRYPT_P = 1;
export const SALT_BYTES = 16;
export const KEY_BYTES = 64;
export const SCRYPT_MAXMEM = 64 * 1024 * 1024;

export const PASSWORD_MIN = 10;
export const PASSWORD_MAX = 1000;

function scrypt(password: string, salt: Buffer, keylen: number, opts: ScryptOptions): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scryptCb(password.normalize('NFKC'), salt, keylen, opts, (err, key) => (err ? reject(err) : resolve(key)));
  });
}

interface Parsed {
  n: number;
  r: number;
  p: number;
  salt: Buffer;
  hash: Buffer;
}

function parseHash(stored: string): Parsed | null {
  const parts = stored.split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return null;
  const [n, r, p] = [Number(parts[1]), Number(parts[2]), Number(parts[3])];
  if (![n, r, p].every((v) => Number.isInteger(v) && v > 0)) return null;
  const salt = Buffer.from(parts[4] ?? '', 'base64');
  const hash = Buffer.from(parts[5] ?? '', 'base64');
  if (salt.length === 0 || hash.length === 0) return null;
  return { n, r, p, salt, hash };
}

/** Hashes a password with the current parameters. */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(SALT_BYTES);
  const key = await scrypt(password, salt, KEY_BYTES, { N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P, maxmem: SCRYPT_MAXMEM });
  return `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt.toString('base64')}$${key.toString('base64')}`;
}

/** True when `password` matches `stored`. A malformed hash never matches. */
export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parsed = parseHash(stored);
  if (!parsed) return false;
  const maxmem = Math.max(SCRYPT_MAXMEM, 128 * parsed.n * parsed.r * 2);
  const key = await scrypt(password, parsed.salt, parsed.hash.length, { N: parsed.n, r: parsed.r, p: parsed.p, maxmem });
  return key.length === parsed.hash.length && timingSafeEqual(key, parsed.hash);
}

/** True when a stored hash uses weaker parameters than the current ones. */
export function needsRehash(stored: string): boolean {
  const parsed = parseHash(stored);
  if (!parsed) return true;
  return parsed.n < SCRYPT_N || parsed.r < SCRYPT_R || parsed.p < SCRYPT_P || parsed.hash.length < KEY_BYTES;
}

/**
 * A stored hash in the current format that no password matches. Only its parameters and lengths matter: scrypt runs
 * with them, so checking a password against it costs what a real check costs. It is a constant rather than a hash
 * made on first use, because making one would run scrypt a second time on the first unknown login after a start.
 */
export const DUMMY_HASH = [
  'scrypt',
  SCRYPT_N,
  SCRYPT_R,
  SCRYPT_P,
  Buffer.alloc(SALT_BYTES, 0x5a).toString('base64'),
  Buffer.alloc(KEY_BYTES).toString('base64'),
].join('$');

/**
 * Runs scrypt against DUMMY_HASH, so a login with an unknown name or without a password takes as long as a real
 * one (14.3). Always false.
 */
export async function verifyDummy(password: string): Promise<false> {
  await verifyPassword(password, DUMMY_HASH);
  return false;
}

// Rules ------------------------------------------------------------------------------------------------------------

let common: Set<string> | null = null;

/**
 * The common-password list shipped with the server (`auth/common-passwords.txt`: SecLists' 10k-most-common.txt, one
 * per line; THIRD_PARTY.md). Entries and passwords are compared in lowercase. Only entries of at least PASSWORD_MIN
 * characters matter, since shorter ones fail the length rule first.
 */
function commonPasswords(): Set<string> {
  if (common) return common;
  try {
    const file = new URL('../../src/auth/common-passwords.txt', import.meta.url);
    const text = readFileSync(file, 'utf8');
    common = new Set(
      text
        .split('\n')
        .map((l) => l.trim().toLowerCase())
        .filter((l) => l !== '' && !l.startsWith('#')),
    );
  } catch (_e) {
    common = new Set();
  }
  return common;
}

export type PasswordProblem = 'too_short' | 'too_long' | 'too_common';

/** Null when the password is acceptable (14.3): 10 to 1,000 characters and not on the common list. */
export function passwordProblem(password: string): PasswordProblem | null {
  const length = [...password].length;
  if (length < PASSWORD_MIN) return 'too_short';
  if (length > PASSWORD_MAX) return 'too_long';
  if (commonPasswords().has(password.toLowerCase())) return 'too_common';
  return null;
}
