// Site health checks (PLAN 13.9): core's checks, then the `site_health.checks` filter. The report and the
// Tools > Site health screen arrive in P2; /healthz (app.ts) is the cheap liveness check and works from P0.
import type { HealthCheck } from '@folio/shared/hooks';
import { notImplementedError } from '../runtime/errors.js';

/** The `info` object of GET /api/v1/site-health (7.4). */
export interface SiteHealthInfo {
  node: string;
  folio: { version: string; commit: string; schema: number };
  sqlite: string;
  dbBytes: number;
  walBytes: number;
  uploadsBytes: number;
  freeBytes: number;
  dirs: Array<{ path: string; writable: boolean }>;
  safeMode: { on: boolean; source: 'env' | 'file' | null };
  lastTickAt: number | null;
  proxy: { trusted: boolean; scheme: string; clientIp: string };
}

export interface SiteHealthRequest {
  lang: string;
  /** What the request that asks looks like, for the Proxy check. */
  forwarded: boolean;
  scheme: string;
  clientIp: string;
}

/** Runs every check; labels and messages are in `req.lang`. */
export async function runHealthChecks(_req: SiteHealthRequest): Promise<{ checks: HealthCheck[]; info: SiteHealthInfo }> {
  throw notImplementedError('P2', 'site health');
}
