// The two error classes a plugin throws (PLAN 9.6, 7.2). The server hands these same classes to every plugin as
// `api.HttpError` and `api.ValidationError`, so `instanceof` works across plugins and core.

export type MessageVars = Record<string, string | number>;

/**
 * An error answer with the format of 7.2: `throw new api.HttpError(404, 'not_found')`. `message` is a key in the
 * plugin's domain, or literal text after '='; without one, core answers with its own `server.errors.<code>` text.
 * Core translates the message into the requester's admin language with `vars`.
 */
export class HttpError extends Error {
  override readonly name = 'HttpError';
  readonly status: number;
  readonly code: string;
  /** The message as the plugin gave it; undefined when it gave none. */
  readonly messageKey: string | undefined;
  readonly vars: MessageVars;

  constructor(status: number, code: string, message?: string, vars?: MessageVars) {
    if (!Number.isInteger(status) || status < 400 || status > 599) {
      throw new RangeError(`HttpError status must be an integer from 400 to 599, got ${String(status)}`);
    }
    super(message ?? code);
    this.status = status;
    this.code = code;
    this.messageKey = message;
    this.vars = vars ?? {};
  }
}

/**
 * A 422 `validation_failed` with one detail (7.2). `message` is a key in the plugin's domain or literal text after
 * '='; `path` points at the value ('doc.blocks[3].attrs.level', 'email'). Thrown from `post.before_save` or
 * `comment.before_save` it rejects the save; from `media.before_store` it rejects the upload.
 */
export class ValidationError extends Error {
  override readonly name = 'ValidationError';
  readonly status = 422;
  readonly code = 'validation_failed';
  readonly path: string | undefined;
  readonly vars: MessageVars;

  constructor(message: string, path?: string, vars?: MessageVars) {
    super(message);
    this.path = path;
    this.vars = vars ?? {};
  }
}
