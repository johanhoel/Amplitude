// What the process shares across modules whose signatures (PLAN 3.5) take no database: the open database and the
// site's public origin. index.ts sets it after the migrations; createApp sets it for tests.
import type { Database } from 'better-sqlite3';
import { getOption } from '../db/options.js';

let db: Database | null = null;
let publicUrl: string | null = null;

export function setRuntimeContext(opts: { db: Database; publicUrl: string | null }): void {
  db = opts.db;
  publicUrl = opts.publicUrl;
}

/** The process's database. Throws before index.ts or createApp set it. */
export function runtimeDb(): Database {
  if (!db) throw new Error('runtime/context.ts: setRuntimeContext() has not run');
  return db;
}

/** FOLIO_PUBLIC_URL, or null when unset. */
export function configuredPublicUrl(): string | null {
  return publicUrl;
}

/**
 * The site origin without a trailing slash (15.4, 5.4): FOLIO_PUBLIC_URL when set (it locks `site_url`), else the
 * `site_url` option, else null (before install).
 */
export function siteUrl(source: Database = runtimeDb()): string | null {
  if (publicUrl) return publicUrl;
  const stored = getOption<unknown>(source, 'site_url', null);
  return typeof stored === 'string' && stored !== '' ? stored.replace(/\/+$/, '') : null;
}

/** True when the public URL is https: cookies are always Secure and admin traffic over http gets a 308 (14.3). */
export function httpsSite(source: Database = runtimeDb()): boolean {
  return siteUrl(source)?.startsWith('https:') ?? false;
}

/**
 * Whether the session cookie is Secure with the `__Host-` name (14.3): always with an https public URL, else when
 * the request itself came over HTTPS (proxy headers count only with FOLIO_TRUST_PROXY).
 */
export function cookieSecure(req: { secure: boolean }, source: Database = runtimeDb()): boolean {
  return httpsSite(source) || req.secure;
}
