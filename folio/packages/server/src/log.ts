// Logging (PLAN 15.6): one JSON object per line on stdout, `{t, level, msg, reqId?, area?, plugin?, ...}`, or
// aligned text with FOLIO_LOG_FORMAT=pretty. Callers never pass bodies, cookies, passwords, tokens or email
// addresses, and IPs only at debug (14.9).

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';
export type LogFormat = 'json' | 'pretty';

/** The server logger, also the type of api.log for plugins (PLAN 3.5, 9.6). */
export interface Logger {
  debug(msg: string, data?: object): void;
  info(msg: string, data?: object): void;
  warn(msg: string, data?: object): void;
  error(msg: string, data?: object): void;
  child(fields: object): Logger;
}

const ORDER: Record<LogLevel, number> = { debug: 10, info: 20, warn: 30, error: 40 };

/** Error objects become `{message, stack}`, so they survive JSON. */
function plain(value: unknown): unknown {
  if (value instanceof Error) return { message: value.message, stack: value.stack };
  return value;
}

function serialize(record: Record<string, unknown>): string {
  try {
    return JSON.stringify(record, (_key, value: unknown) => plain(value));
  } catch (_e) {
    // A circular structure: keep the line, drop the data.
    return JSON.stringify({ t: record['t'], level: record['level'], msg: record['msg'], dataDropped: true });
  }
}

function text(value: unknown): string {
  if (typeof value === 'string') return value;
  try {
    return JSON.stringify(plain(value));
  } catch (_e) {
    return '[unprintable]';
  }
}

/** One JSON object per line on stdout (`{t, level, msg, ...}`), or aligned text with `format: 'pretty'`. */
export function createLogger(
  opts: { level: LogLevel; format: LogFormat },
  fields: object = {},
  write: (line: string) => void = (line) => process.stdout.write(`${line}\n`),
): Logger {
  const emit = (level: LogLevel, msg: string, data?: object): void => {
    if (ORDER[level] < ORDER[opts.level]) return;
    const t = new Date().toISOString();
    if (opts.format === 'json') {
      write(serialize({ t, level, msg, ...fields, ...data }));
      return;
    }
    const extra = Object.entries({ ...fields, ...data })
      .map(([key, value]) => `${key}=${text(value)}`)
      .join(' ');
    write(`${t.slice(11, 19)} ${level.padEnd(5)} ${msg}${extra ? ` ${extra}` : ''}`);
  };
  return {
    debug: (msg, data) => emit('debug', msg, data),
    info: (msg, data) => emit('info', msg, data),
    warn: (msg, data) => emit('warn', msg, data),
    error: (msg, data) => emit('error', msg, data),
    child: (more) => createLogger(opts, { ...fields, ...more }, write),
  };
}

/** A logger that writes nothing (tests, the CLI's quiet paths). */
export function silentLogger(): Logger {
  const logger: Logger = {
    debug: () => undefined,
    info: () => undefined,
    warn: () => undefined,
    error: () => undefined,
    child: () => logger,
  };
  return logger;
}

/** A logger that keeps its records in memory, for tests that check what was logged. */
export function memoryLogger(level: LogLevel = 'debug'): Logger & { records: Record<string, unknown>[] } {
  const records: Record<string, unknown>[] = [];
  const logger = createLogger({ level, format: 'json' }, {}, (line) => {
    records.push(JSON.parse(line) as Record<string, unknown>);
  });
  return Object.assign(logger, { records });
}

/** Routes whose path carries a secret: the reset and invite token (7.4) and the preview token (8.1). */
const SECRET_SEGMENTS = [/^(\/api\/v1\/auth\/token\/)[^/]+/i, /^(\/preview\/)[^/]+/i];

/** The path as logs and `request.finished` show it, with a token segment replaced by `:token` (14.9, 15.6). */
export function redactPath(path: string): string {
  for (const re of SECRET_SEGMENTS) if (re.test(path)) return path.replace(re, '$1:token');
  return path;
}

/**
 * A Referer header as `request.finished` and `site.not_found` hand it to plugins (15.6): the origin and the path with
 * redactPath applied, without the query, which can hold a token too (`/admin/login/reset?token=`). Anything that is
 * not an http or https URL becomes ''.
 */
export function redactReferrer(raw: string): string {
  if (raw === '') return '';
  let url: URL;
  try {
    url = new URL(raw);
  } catch (_e) {
    return '';
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return '';
  return `${url.origin}${redactPath(url.pathname)}`;
}
