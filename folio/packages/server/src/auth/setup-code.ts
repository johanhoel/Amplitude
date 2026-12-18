// The setup code (PLAN 13.2, 14.3): 10 characters of Crockford base32 (50 bits) made at the first start without a
// user, kept in /data/setup-code.txt (mode 600) and in memory, logged once at warn, and deleted when setup ends.
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { chmodSync, existsSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import type { Database } from 'better-sqlite3';
import type { Logger } from '../log.js';
import { hasUsers } from './users.js';

const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
export const SETUP_CODE_LENGTH = 10;

let current: string | null = null;

/** A new code from crypto.randomBytes: 10 symbols of 5 bits each. */
export function generateSetupCode(): string {
  const bytes = randomBytes(SETUP_CODE_LENGTH);
  let out = '';
  for (const b of bytes) out += ALPHABET[b & 31];
  return out;
}

/** `K7M2Q9XD4P` as `K7M2-Q9XD-4P`, the form people read and type. */
export function formatSetupCode(code: string): string {
  return `${code.slice(0, 4)}-${code.slice(4, 8)}-${code.slice(8)}`;
}

/** What a person typed, in canonical form: upper case, no spaces or hyphens, I and L read as 1, O as 0. */
export function normalizeSetupCode(input: string): string {
  return input
    .toUpperCase()
    .replace(/[\s-]/g, '')
    .replace(/[IL]/g, '1')
    .replace(/O/g, '0');
}

function valid(code: string): boolean {
  return code.length === SETUP_CODE_LENGTH && [...code].every((c) => ALPHABET.includes(c));
}

function readFile(file: string): string | null {
  try {
    const code = normalizeSetupCode(readFileSync(file, 'utf8').trim());
    return valid(code) ? code : null;
  } catch (_e) {
    return null;
  }
}

/**
 * Makes the setup code when the database has no user (15.5 step 7). A code already in the file is kept, so the
 * one printed before a restart still works. Returns null when the site is installed.
 */
export function ensureSetupCode(db: Database, file: string, opts: { log: Logger; installUrl: string }): string | null {
  if (hasUsers(db)) {
    current = null;
    return null;
  }
  const code = readFile(file) ?? generateSetupCode();
  writeFileSync(file, `${formatSetupCode(code)}\n`, { mode: 0o600 });
  chmodSync(file, 0o600);
  current = code;
  opts.log.warn(`Folio is not set up. Open ${opts.installUrl} and enter the setup code: ${formatSetupCode(code)}`);
  return code;
}

/** The code for `folio setup-code`: from memory in the server, from the file in the CLI. Null once installed. */
export function readSetupCode(db: Database, file: string): string | null {
  if (hasUsers(db)) return null;
  return current ?? readFile(file);
}

/** Compares what was typed with the code in constant time (14.3). */
export function checkSetupCode(input: string, code: string | null): boolean {
  if (code === null) return false;
  const a = Buffer.from(normalizeSetupCode(input));
  const b = Buffer.from(code);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Deletes the file and wipes the code from memory (13.2 step 6). */
export function clearSetupCode(file: string): void {
  current = null;
  if (existsSync(file)) unlinkSync(file);
}
