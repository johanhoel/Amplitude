// What every `folio` command gets (PLAN 13.9): the parsed config, the data paths, output streams and stdin. The
// database opens with busy_timeout 5000, so commands work while the server runs. Output is English.
import { existsSync } from 'node:fs';
import type { Database } from 'better-sqlite3';
import type { Config } from '../config.js';
import { openDatabase, schemaVersion } from '../db/open.js';
import type { DataPaths } from '../paths.js';

export interface CliIo {
  out(text: string): void;
  err(text: string): void;
  /** Everything on stdin, for --password-stdin. */
  readStdin(): Promise<string>;
}

export interface CliContext {
  config: Config;
  paths: DataPaths;
  io: CliIo;
}

/** Exit codes of 13.9. */
export const EXIT_OK = 0;
export const EXIT_ERROR = 1;
export const EXIT_USAGE = 2;

/** A command module: `run` gets the arguments after the command name and returns the exit code. */
export interface CliCommand {
  usage: string;
  run(args: string[], ctx: CliContext): Promise<number>;
}

export class CliError extends Error {
  readonly exitCode: number;

  constructor(message: string, exitCode = EXIT_ERROR) {
    super(message);
    this.name = 'CliError';
    this.exitCode = exitCode;
  }
}

/** Opens the site database; a CliError when Folio has not started on this data directory yet. */
export function openCliDatabase(ctx: CliContext): Database {
  if (!existsSync(ctx.paths.db)) {
    throw new CliError(`No database at ${ctx.paths.db}. Start Folio once first, or check FOLIO_DATA_DIR.`);
  }
  const db = openDatabase(ctx.paths.db, { fileMustExist: true });
  if (schemaVersion(db) === 0) {
    db.close();
    throw new CliError('The database has no schema yet. Start Folio once first.');
  }
  return db;
}

/** Splits arguments into positional values and `--flag` / `--name value` options. */
export function parseArgs(args: readonly string[], valueFlags: readonly string[] = []): {
  positional: string[];
  flags: Set<string>;
  values: Map<string, string>;
} {
  const positional: string[] = [];
  const flags = new Set<string>();
  const values = new Map<string, string>();
  for (let i = 0; i < args.length; i++) {
    const arg = args[i] ?? '';
    if (arg.startsWith('--')) {
      const eq = arg.indexOf('=');
      const name = eq === -1 ? arg.slice(2) : arg.slice(2, eq);
      if (valueFlags.includes(name)) {
        const value = eq === -1 ? args[++i] : arg.slice(eq + 1);
        if (value === undefined) throw new CliError(`--${name} needs a value`, EXIT_USAGE);
        values.set(name, value);
      } else {
        flags.add(name);
      }
    } else {
      positional.push(arg);
    }
  }
  return { positional, flags, values };
}

/** A command of a later phase: registered with its final name and usage, it says when it arrives. */
export function laterPhase(usage: string, phase: string): CliCommand {
  return {
    usage,
    run: async (_args, ctx) => {
      ctx.io.err(`folio ${usage.split(' ')[0] ?? ''}: not implemented until ${phase}`);
      return EXIT_ERROR;
    },
  };
}
