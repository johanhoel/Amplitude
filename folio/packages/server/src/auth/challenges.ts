// Second login steps (PLAN 9.11, 14.3, 3.5). Plugins register challenges (the security plugin's TOTP); after a
// correct password core collects the ones that apply and stores an `auth_challenges` row (5 min, 5 attempts).
import { createHash, randomBytes } from 'node:crypto';
import type { Database } from 'better-sqlite3';
import type { ChallengeDef } from '@folio/plugin-api';
import type { User } from '@folio/shared/hooks';
import type { Logger } from '../log.js';

export type { ChallengeDef };

export type RegisteredChallenge = ChallengeDef & { owner: string };

export const CHALLENGE_MS = 5 * 60_000;
export const CHALLENGE_ATTEMPTS = 5;

const registry = new Map<string, RegisteredChallenge>();

/** Registers a challenge (3.5). A second registration with the same id replaces the first. */
export function registerChallenge(def: RegisteredChallenge): void {
  registry.set(def.id, def);
}

export function unregisterOwner(owner: string): void {
  for (const [id, def] of registry) if (def.owner === owner) registry.delete(id);
}

export function getChallenge(id: string): RegisteredChallenge | undefined {
  return registry.get(id);
}

/** The challenges that apply to a user; one that throws in `appliesTo` is logged and counts as applying. */
export async function challengesFor(user: User, log?: Logger): Promise<RegisteredChallenge[]> {
  const out: RegisteredChallenge[] = [];
  for (const def of registry.values()) {
    try {
      if (await def.appliesTo(user)) out.push(def);
    } catch (e) {
      log?.error('challenge appliesTo failed', { plugin: def.owner, challenge: def.id, error: e instanceof Error ? e.message : String(e) });
      out.push(def);
    }
  }
  return out;
}

/** Stores a pending challenge and returns its id for the login screen. */
export function startChallenge(
  db: Database,
  user: User,
  kinds: readonly string[],
  opts: { remember: boolean; next?: string | null; now?: number },
): string {
  const id = randomBytes(32).toString('base64url');
  const now = opts.now ?? Date.now();
  db.prepare(
    'INSERT INTO auth_challenges (id_hash, user_id, kinds, remember, next, attempts, expires_at) VALUES (?, ?, ?, ?, ?, 0, ?)',
  ).run(createHash('sha256').update(id).digest(), user.id, JSON.stringify(kinds), opts.remember ? 1 : 0, opts.next ?? null, now + CHALLENGE_MS);
  return id;
}

/** Forgets every registration (tests). */
export function resetChallenges(): void {
  registry.clear();
}
