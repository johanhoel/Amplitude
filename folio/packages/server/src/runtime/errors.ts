// The error core code throws for an API answer (PLAN 7.2), and the zod helper every route module uses (7.5).
// app.ts re-exports HttpError, so `import { HttpError } from '../app.js'` keeps working for the api/ modules.
import type { z } from 'zod';

/** The delivery phases of PLAN 18.2. */
export type Phase = 'P0' | 'P1' | 'P2' | 'P3' | 'P4' | 'P5';

/** One entry of `error.details` before translation: a path and either a zod issue or a message key. */
export interface ErrorDetail {
  path: string;
  /** Translated with `zodIssueMessage` in the requester's admin language. */
  issue?: z.core.$ZodIssue;
  /** A key in the admin domain, area server, used when there is no issue. */
  key?: string;
  vars?: Record<string, string | number>;
  blockId?: string;
  /**
   * More fields for the detail, copied as they are after `path`, `message` and `blockId` (which they cannot
   * replace): the 409 of 12.10 adds `version`, `updatedAt` and `updatedBy`.
   */
  extra?: Record<string, unknown>;
}

/**
 * An error with a status and a code of PLAN 7.2. The error handler turns it into the error shape, with the message
 * from `server.errors.<code>` in the requester's admin language and `vars` filled in.
 */
export class HttpError extends Error {
  readonly status: number;
  readonly code: string;
  readonly vars: Record<string, string | number>;
  readonly details: readonly ErrorDetail[];
  /** Extra response headers, for example Retry-After on a 429 or WWW-Authenticate on a 401. */
  readonly headers: Record<string, string>;

  constructor(
    status: number,
    code: string,
    message?: string,
    vars: Record<string, string | number> = {},
    opts: { details?: readonly ErrorDetail[]; headers?: Record<string, string> } = {},
  ) {
    super(message ?? code);
    this.name = 'HttpError';
    this.status = status;
    this.code = code;
    this.vars = vars;
    this.details = opts.details ?? [];
    this.headers = opts.headers ?? {};
  }
}

/**
 * What a stub of a later phase throws: 501 `not_implemented`, with the phase in the message and in the vars of
 * `server.errors.not_implemented`.
 */
export function notImplementedError(phase: Phase, what?: string): HttpError {
  const message = `${what ? `${what}: ` : ''}not implemented until ${phase}`;
  return new HttpError(501, 'not_implemented', message, { phase });
}

function issuePath(path: readonly PropertyKey[]): string {
  let out = '';
  for (const part of path) {
    if (typeof part === 'number') out += `[${part}]`;
    else out += out === '' ? String(part) : `.${String(part)}`;
  }
  return out;
}

/** A 422 `validation_failed` carrying the zod issues; the error handler translates each one. */
export function validationError(error: z.ZodError): HttpError {
  const details = error.issues.map((issue) => ({ path: issuePath(issue.path), issue }));
  return new HttpError(422, 'validation_failed', undefined, {}, { details });
}

/**
 * Parses `value` with `schema` or throws the 422 of 7.5. The issues keep their input, so a missing value reads as
 * `required` rather than `invalid_type`.
 */
export function parseWith<S extends z.ZodType>(schema: S, value: unknown): z.output<S> {
  const result = schema.safeParse(value, { reportInput: true });
  if (!result.success) throw validationError(result.error);
  return result.data;
}

/**
 * True for errors shaped like an HttpError: core's class above or the plugin API's (9.6), which carries the same
 * fields. Matched by shape, so a plugin that bundles its own copy of @folio/plugin-api is still understood.
 */
export function isHttpErrorLike(err: unknown): err is { status: number; code: string; message: string; vars?: unknown } {
  if (!(err instanceof Error)) return false;
  const e = err as Error & { status?: unknown; code?: unknown };
  return (
    typeof e.status === 'number' && Number.isInteger(e.status) && e.status >= 400 && e.status <= 599 && typeof e.code === 'string'
  );
}

/** True for the plugin API's ValidationError (9.6, 9.7), matched by shape for the same reason. */
export function isValidationErrorLike(err: unknown): boolean {
  return err instanceof Error && err.name === 'ValidationError' && (err as Error & { status?: unknown }).status === 422;
}
