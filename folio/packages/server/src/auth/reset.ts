// Reset and invite tokens (PLAN 14.3): 32 random bytes, only the sha256 stored, single use. A used token stays until
// it expires, so a second use answers 409 `token_used`. Reset tokens last 24 h; invites last `invite_days`.
import { createHash, randomBytes } from 'node:crypto';
import type { Database } from 'better-sqlite3';

export type TokenKind = 'reset' | 'invite';
export const RESET_TOKEN_MS = 24 * 3600_000;

export interface TokenRow {
  token_hash: Buffer;
  user_id: number;
  kind: TokenKind;
  created_by: number | null;
  used_at: number | null;
  expires_at: number;
}

export type TokenLookup =
  | { status: 'ok'; row: TokenRow }
  | { status: 'expired'; row: TokenRow }
  | { status: 'used'; row: TokenRow }
  | { status: 'missing' };

function hash(token: string): Buffer {
  return createHash('sha256').update(token).digest();
}

/**
 * Makes a token for a user and returns its value. An invite replaces the user's earlier invite token; a reset
 * replaces earlier unused reset tokens.
 */
export function createToken(
  db: Database,
  userId: number,
  kind: TokenKind,
  opts: { createdBy: number | null; ttlMs: number; now?: number },
): { token: string; expiresAt: number } {
  const now = opts.now ?? Date.now();
  const token = randomBytes(32).toString('base64url');
  const expiresAt = now + opts.ttlMs;
  db.transaction(() => {
    db.prepare('DELETE FROM reset_tokens WHERE user_id = ? AND kind = ? AND used_at IS NULL').run(userId, kind);
    db.prepare(
      'INSERT INTO reset_tokens (token_hash, user_id, kind, created_by, expires_at) VALUES (?, ?, ?, ?, ?)',
    ).run(hash(token), userId, kind, opts.createdBy, expiresAt);
  })();
  return { token, expiresAt };
}

/** What a token is worth now, without using it. */
export function lookupToken(db: Database, token: string, now = Date.now()): TokenLookup {
  if (token.length < 20 || token.length > 100) return { status: 'missing' };
  const row = db.prepare('SELECT * FROM reset_tokens WHERE token_hash = ?').get(hash(token)) as TokenRow | undefined;
  if (!row) return { status: 'missing' };
  if (row.used_at !== null) return { status: 'used', row };
  if (row.expires_at <= now) return { status: 'expired', row };
  return { status: 'ok', row };
}

/** Marks a token used; false when another request used it first. */
export function useToken(db: Database, row: TokenRow, now = Date.now()): boolean {
  return (
    db.prepare('UPDATE reset_tokens SET used_at = ? WHERE token_hash = ? AND used_at IS NULL').run(now, row.token_hash)
      .changes === 1
  );
}

/** Deletes a user's tokens of one kind (revoking an invite). */
export function deleteTokens(db: Database, userId: number, kind: TokenKind): void {
  db.prepare('DELETE FROM reset_tokens WHERE user_id = ? AND kind = ?').run(userId, kind);
}

/** Deletes tokens past their expiry (task core.reset_tokens_cleanup). */
export function purgeExpiredTokens(db: Database, now = Date.now()): number {
  return db.prepare('DELETE FROM reset_tokens WHERE expires_at <= ?').run(now).changes;
}

/** The admin link for a token: `/admin/login/reset?token=` or `/admin/login/invite?token=` (13.1). */
export function tokenLink(siteUrl: string, kind: TokenKind, token: string): string {
  return `${siteUrl.replace(/\/+$/, '')}/admin/login/${kind}?token=${encodeURIComponent(token)}`;
}
