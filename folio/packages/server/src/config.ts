// Settings from the environment (PLAN 15.4). Every variable is parsed with zod at start; a bad value stops the
// server with one line per problem (ConfigError.problems).
import { readFileSync } from 'node:fs';
import { z } from 'zod';
import { isIpOrCidr } from '@folio/shared/util';
import type { LogFormat, LogLevel } from './log.js';
import { appPaths } from './paths.js';

/**
 * The Express `trust proxy` value (15.4, 7.6): false (ignore X-Forwarded-*), a hop count, or a list of addresses,
 * CIDR ranges and the Express names `loopback`, `linklocal` and `uniquelocal`.
 */
export type TrustProxy = false | number | string[];

export interface Config {
  port: number;
  host: string;
  dataDir: string;
  /** The site's origin without a trailing slash (`https://home.example.net`), or null when unset. */
  publicUrl: string | null;
  trustProxy: TrustProxy;
  hsts: boolean;
  uploadMaxMb: number;
  imageMaxPixels: number;
  minFreeMb: number;
  sessionDays: number;
  logLevel: LogLevel;
  logFormat: LogFormat;
  /** FOLIO_SAFE_MODE=1; the file /data/safe-mode is read separately at start (15.5). */
  safeMode: boolean;
  allowFileMods: boolean;
  disallowUnfilteredHtml: boolean;
  allowPrivateWebhooks: boolean;
  importMaxMb: number;
  demo: boolean;
  demoPassword: string | null;
  /** The default site timezone at install (TZ). */
  timezone: string;
  /** From version.json (written by npm run build), else folio/package.json. */
  version: string;
  /** From version.json, else FOLIO_COMMIT, else `unknown`. */
  commit: string;
}

/** One line per bad variable, as the server prints them before it exits. */
export class ConfigError extends Error {
  readonly problems: readonly string[];

  constructor(problems: readonly string[]) {
    super(problems.join('\n'));
    this.name = 'ConfigError';
    this.problems = problems;
  }
}

const LOG_LEVELS = ['debug', 'info', 'warn', 'error'] as const;
const TRUST_PROXY_NAMES = new Set(['loopback', 'linklocal', 'uniquelocal']);

function readJson(file: string): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(readFileSync(file, 'utf8'));
    return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : null;
  } catch (_e) {
    return null;
  }
}

function readVersion(envCommit: string | undefined): { version: string; commit: string } {
  const built = readJson(appPaths.versionFile);
  const pkg = readJson(appPaths.packageJson);
  const version = built?.['version'] ?? pkg?.['version'];
  const commit = built?.['commit'];
  return {
    version: typeof version === 'string' ? version : '0.0.0',
    commit: typeof commit === 'string' && commit !== '' ? commit : envCommit || 'unknown',
  };
}

const flag = z
  .string()
  .trim()
  .toLowerCase()
  .refine((v) => ['', '0', '1', 'true', 'false'].includes(v), { message: 'must be 0 or 1' })
  .transform((v) => v === '1' || v === 'true');

function int(min: number, max: number): z.ZodType<number, string> {
  return z
    .string()
    .trim()
    .regex(/^\d+$/, { message: `must be a whole number from ${min} to ${max}` })
    .transform(Number)
    .refine((n) => n >= min && n <= max, { message: `must be a whole number from ${min} to ${max}` });
}

/** `https://home.example.net` or `http://192.168.1.10:8070`: an origin, no path, query or credentials. */
const publicUrl = z
  .string()
  .trim()
  .transform((value, ctx) => {
    let url: URL;
    try {
      url = new URL(value);
    } catch (_e) {
      ctx.addIssue({ code: 'custom', message: 'must be a URL such as https://home.example.net' });
      return z.NEVER;
    }
    const plainPath = url.pathname === '/' || url.pathname === '';
    if (
      (url.protocol !== 'http:' && url.protocol !== 'https:') ||
      !plainPath ||
      url.search !== '' ||
      url.hash !== '' ||
      url.username !== '' ||
      url.password !== ''
    ) {
      ctx.addIssue({ code: 'custom', message: 'must be an http or https origin with no path, such as https://home.example.net' });
      return z.NEVER;
    }
    return url.origin;
  });

const trustProxy = z
  .string()
  .trim()
  .transform((value, ctx): TrustProxy => {
    if (value === '' || value === '0' || value.toLowerCase() === 'false') return false;
    if (/^\d+$/.test(value)) return Number(value);
    const parts = value
      .split(',')
      .map((part) => part.trim())
      .filter((part) => part !== '');
    const bad = parts.filter((part) => !TRUST_PROXY_NAMES.has(part) && !isIpOrCidr(part));
    if (bad.length > 0 || parts.length === 0) {
      ctx.addIssue({
        code: 'custom',
        message: `must be loopback, a hop count, or a comma-separated list of addresses and CIDR ranges (bad: ${bad.join(', ') || 'empty'})`,
      });
      return z.NEVER;
    }
    return parts;
  });

const timezone = z
  .string()
  .trim()
  .refine(
    (tz) => {
      try {
        new Intl.DateTimeFormat('en', { timeZone: tz });
        return true;
      } catch (_e) {
        return false;
      }
    },
    { message: 'must be an IANA time zone such as Europe/Stockholm' },
  );

const envSchema = z.object({
  FOLIO_PORT: int(0, 65535).default(8070),
  FOLIO_HOST: z.string().trim().min(1).default('0.0.0.0'),
  FOLIO_DATA_DIR: z.string().trim().min(1).default('/data'),
  FOLIO_PUBLIC_URL: publicUrl.optional(),
  FOLIO_TRUST_PROXY: trustProxy.default(false),
  FOLIO_HSTS: flag.default(false),
  FOLIO_UPLOAD_MAX_MB: int(1, 10_000).default(32),
  FOLIO_IMAGE_MAX_PIXELS: int(1, 1_000_000_000).default(50_000_000),
  FOLIO_MIN_FREE_MB: int(0, 10_000_000).default(500),
  FOLIO_SESSION_DAYS: int(1, 365).default(14),
  FOLIO_LOG_LEVEL: z.enum(LOG_LEVELS, { message: 'must be one of debug, info, warn, error' }).default('info'),
  FOLIO_LOG_FORMAT: z.enum(['json', 'pretty'], { message: 'must be json or pretty' }).default('json'),
  FOLIO_SAFE_MODE: flag.default(false),
  FOLIO_ALLOW_FILE_MODS: flag.default(false),
  FOLIO_DISALLOW_UNFILTERED_HTML: flag.default(false),
  FOLIO_ALLOW_PRIVATE_WEBHOOKS: flag.default(false),
  FOLIO_IMPORT_MAX_MB: int(1, 100_000).default(256),
  FOLIO_DEMO: flag.default(false),
  FOLIO_DEMO_PASSWORD: z.string().optional(),
  FOLIO_COMMIT: z.string().trim().optional(),
  TZ: timezone.default('UTC'),
});

/** Empty values count as unset, as compose writes `FOLIO_PUBLIC_URL=` for an unset variable. */
function present(env: NodeJS.ProcessEnv): Record<string, string> {
  const out: Record<string, string> = {};
  for (const key of Object.keys(envSchema.shape)) {
    const value = env[key];
    if (value !== undefined && value.trim() !== '') out[key] = value;
  }
  return out;
}

/** Parses the environment (15.4). Throws a ConfigError with one line per bad value. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = envSchema.safeParse(present(env));
  if (!parsed.success) {
    const problems = parsed.error.issues.map((issue) => {
      const name = String(issue.path[0] ?? 'environment');
      return `${name}: ${issue.message} (got "${String(env[name] ?? '')}")`;
    });
    throw new ConfigError(problems);
  }
  const e = parsed.data;
  if (e.FOLIO_DEMO && (e.FOLIO_DEMO_PASSWORD === undefined || e.FOLIO_DEMO_PASSWORD.length < 10)) {
    throw new ConfigError(['FOLIO_DEMO_PASSWORD: required with FOLIO_DEMO=1, at least 10 characters']);
  }
  return {
    port: e.FOLIO_PORT,
    host: e.FOLIO_HOST,
    dataDir: e.FOLIO_DATA_DIR,
    publicUrl: e.FOLIO_PUBLIC_URL ?? null,
    trustProxy: e.FOLIO_TRUST_PROXY,
    hsts: e.FOLIO_HSTS,
    uploadMaxMb: e.FOLIO_UPLOAD_MAX_MB,
    imageMaxPixels: e.FOLIO_IMAGE_MAX_PIXELS,
    minFreeMb: e.FOLIO_MIN_FREE_MB,
    sessionDays: e.FOLIO_SESSION_DAYS,
    logLevel: e.FOLIO_LOG_LEVEL,
    logFormat: e.FOLIO_LOG_FORMAT,
    safeMode: e.FOLIO_SAFE_MODE,
    allowFileMods: e.FOLIO_ALLOW_FILE_MODS,
    disallowUnfilteredHtml: e.FOLIO_DISALLOW_UNFILTERED_HTML,
    allowPrivateWebhooks: e.FOLIO_ALLOW_PRIVATE_WEBHOOKS,
    importMaxMb: e.FOLIO_IMPORT_MAX_MB,
    demo: e.FOLIO_DEMO,
    demoPassword: e.FOLIO_DEMO ? (e.FOLIO_DEMO_PASSWORD ?? null) : null,
    timezone: e.TZ,
    ...readVersion(e.FOLIO_COMMIT),
  };
}

/** True when the public URL is https: cookies are then always Secure and admin traffic is sent there (14.3). */
export function httpsPublicUrl(config: Pick<Config, 'publicUrl'>): boolean {
  return config.publicUrl?.startsWith('https:') ?? false;
}
