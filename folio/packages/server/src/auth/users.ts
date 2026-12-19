// Reading users and resolving what they may do (PLAN 6, 7.3, 14.4). `can()` here is the server's: it maps meta
// capabilities, runs `caps.map_meta`, and checks the user's capabilities after `user.capabilities`.
import type { Database } from 'better-sqlite3';
import {
  DO_NOT_ALLOW,
  clampFilteredCapabilities,
  isRole,
  mapMetaCap,
  roleCapabilities,
  type Role,
  type RoleCapabilityOptions,
} from '@folio/shared/caps';
import type { User, UserRef } from '@folio/shared/hooks';
import { applyFilters } from '../runtime/hooks.js';

/** A `users` row (5.1). The password hash never leaves the auth modules. */
export interface UserRow {
  id: number;
  login: string;
  email: string;
  password_hash: string | null;
  display_name: string;
  nicename: string;
  role: string;
  locale: string | null;
  bio: string;
  url: string;
  avatar_media_id: number | null;
  must_reset: number;
  invited_at: number | null;
  created_at: number;
  last_login_at: number | null;
  disabled_at: number | null;
}

/** The read shape of 7.3. */
export function toUser(row: UserRow): User {
  return {
    id: row.id,
    login: row.login,
    email: row.email,
    displayName: row.display_name,
    nicename: row.nicename,
    role: isRole(row.role) ? row.role : 'subscriber',
    locale: row.locale,
    createdAt: row.created_at,
    lastLoginAt: row.last_login_at,
    disabledAt: row.disabled_at,
    invitedAt: row.invited_at,
  };
}

export function userRef(user: Pick<User, 'id' | 'login' | 'displayName'>): UserRef {
  return { id: user.id, login: user.login, displayName: user.displayName };
}

export function getUserRow(db: Database, id: number): UserRow | undefined {
  return db.prepare('SELECT * FROM users WHERE id = ?').get(id) as UserRow | undefined;
}

export function getUserById(db: Database, id: number): User | undefined {
  const row = getUserRow(db, id);
  return row ? toUser(row) : undefined;
}

/** A user by login or email address, case-insensitive (login and lost password accept either). */
export function getUserRowByLogin(db: Database, loginOrEmail: string): UserRow | undefined {
  const value = loginOrEmail.trim();
  if (value === '') return undefined;
  const byLogin = db.prepare('SELECT * FROM users WHERE login = ?').get(value) as UserRow | undefined;
  if (byLogin) return byLogin;
  return value.includes('@') ? (db.prepare('SELECT * FROM users WHERE email = ?').get(value) as UserRow | undefined) : undefined;
}

/** True once any user exists: the site is installed (13.2 step 7, 14.3). */
export function hasUsers(db: Database): boolean {
  return db.prepare('SELECT 1 FROM users LIMIT 1').get() !== undefined;
}

/** Active administrators (not disabled), for the last-administrator rule (6.3, 7.4). */
export function activeAdminCount(db: Database): number {
  const row = db
    .prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'administrator' AND disabled_at IS NULL")
    .get() as { n: number };
  return row.n;
}

// Capabilities -----------------------------------------------------------------------------------------------

let capabilityOptions: RoleCapabilityOptions = {};
const pluginCapabilities = new Map<string, Record<string, readonly Role[]>>();

/** The environment switches of 6.1 (FOLIO_DISALLOW_UNFILTERED_HTML, FOLIO_ALLOW_FILE_MODS). */
export function setCapabilityOptions(opts: { disallowUnfilteredHtml: boolean; allowFileMods: boolean }): void {
  capabilityOptions = { disallowUnfilteredHtml: opts.disallowUnfilteredHtml, allowFileMods: opts.allowFileMods };
}

/** An active plugin's manifest capabilities (capability to roles, 6.1); they go away on deactivation. */
export function setPluginCapabilities(owner: string, caps: Record<string, readonly Role[]>): void {
  pluginCapabilities.set(owner, caps);
}

export function removePluginCapabilities(owner: string): void {
  pluginCapabilities.delete(owner);
}

function options(): RoleCapabilityOptions {
  const merged: Record<string, Role[]> = {};
  for (const caps of pluginCapabilities.values()) {
    for (const [cap, roles] of Object.entries(caps)) merged[cap] = [...(merged[cap] ?? []), ...roles];
  }
  return { ...capabilityOptions, pluginCapabilities: merged };
}

/**
 * The capabilities of a user (6.1): the role's, the environment switches, active plugins', then the
 * `user.capabilities` filter, whose result cannot give administrator-only capabilities to anyone below.
 * A disabled user has none.
 */
export async function capabilitiesOf(user: User): Promise<Set<string>> {
  if (user.disabledAt !== null) return new Set();
  const opts = options();
  const base = [...roleCapabilities(user.role, opts)];
  const filtered = await applyFilters('user.capabilities', base, { user });
  return clampFilteredCapabilities(user.role, filtered, opts);
}

/**
 * The server's capability check (14.4): meta capabilities map through `mapMetaCap` and the `caps.map_meta`
 * filter, then every needed capability must be in `capabilitiesOf(user)`. Visitors (null) pass only where
 * nothing is needed.
 */
export async function can(user: User | null, cap: string, object?: unknown): Promise<boolean> {
  const capUser = user ? { id: user.id, role: user.role } : null;
  const mapped = mapMetaCap(cap, capUser, object);
  const needed = await applyFilters('caps.map_meta', mapped, { cap, user, object });
  if (needed.length === 0) return true;
  if (user === null || needed.includes(DO_NOT_ALLOW)) return false;
  const has = await capabilitiesOf(user);
  return needed.every((c) => has.has(c));
}
