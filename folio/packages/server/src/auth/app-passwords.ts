// Application passwords (PLAN 14.11, 13.14, D61): HTTP Basic credentials for /api/v1, stored as scrypt hashes in the
// users.password_hash format, shown once as four groups of four characters, at most 20 per user. The database
// functions arrive in P2; the format helpers work now.
import { randomBytes } from 'node:crypto';
import type { Database } from 'better-sqlite3';
import type { User } from '@folio/shared/hooks';
import { notImplementedError } from '../runtime/errors.js';

/** 32 symbols, so each character carries 5 bits and 16 characters carry 80 (14.11). */
export const APP_PASSWORD_ALPHABET = '0123456789abcdefghjkmnpqrstvwxyz';
export const APP_PASSWORD_LENGTH = 16;
export const APP_PASSWORDS_PER_USER = 20;

/** A row of `GET /api/v1/users/me/app-passwords` (7.4). */
export interface AppPasswordInfo {
  id: number;
  name: string;
  createdAt: number;
  lastUsedAt: number | null;
  lastIp: string | null;
}

/** A new password: 16 symbols from the alphabet. */
export function generateAppPassword(): string {
  let out = '';
  for (const b of randomBytes(APP_PASSWORD_LENGTH)) out += APP_PASSWORD_ALPHABET[b & 31];
  return out;
}

/** `abcd efgh jkmn pqrs`: how the password is shown once. */
export function formatAppPassword(password: string): string {
  return password.match(/.{1,4}/g)?.join(' ') ?? password;
}

/** What a client sent, in stored form: spaces and hyphens dropped, lower case (13.14). */
export function normalizeAppPassword(input: string): string {
  return input.replace(/[\s-]/g, '').toLowerCase();
}

/** Creates one (session only, after a recent confirm-password) and returns the password once. */
export async function createAppPassword(_db: Database, _user: User, _name: string): Promise<{ id: number; name: string; password: string }> {
  throw notImplementedError('P2', 'application passwords');
}

export function listAppPasswords(_db: Database, _userId: number): AppPasswordInfo[] {
  throw notImplementedError('P2', 'application passwords');
}

/** Revokes one password, or all of a user's when `id` is null; clears the verification cache. Returns the count. */
export function revokeAppPassword(_db: Database, _userId: number, _id: number | null, _by: User | null): number {
  throw notImplementedError('P2', 'application passwords');
}
