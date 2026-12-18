// `folio reset-password <login> [--password-stdin]` (PLAN 13.9, 14.3): prints a one-time reset link valid 24 h,
// or with --password-stdin sets the password read from stdin and ends the user's sessions.
import { passwordProblem, hashPassword } from '../auth/passwords.js';
import { RESET_TOKEN_MS, createToken, tokenLink } from '../auth/reset.js';
import { destroyUserSessions } from '../auth/sessions.js';
import { getUserRowByLogin } from '../auth/users.js';
import { getOption } from '../db/options.js';
import { CliError, EXIT_OK, EXIT_USAGE, openCliDatabase, parseArgs, type CliCommand } from './context.js';

const PROBLEMS = {
  too_short: 'The password is too short: use at least 10 characters.',
  too_long: 'The password is too long: use at most 1000 characters.',
  too_common: 'That password is on the list of common passwords. Choose another.',
} as const;

export const resetPassword: CliCommand = {
  usage: 'reset-password <login> [--password-stdin]',
  async run(args, ctx) {
    const { positional, flags } = parseArgs(args);
    const login = positional[0];
    const unknown = [...flags].filter((f) => f !== 'password-stdin');
    if (login === undefined || positional.length > 1 || unknown.length > 0) {
      ctx.io.err('Usage: folio reset-password <login> [--password-stdin]');
      return EXIT_USAGE;
    }
    const db = openCliDatabase(ctx);
    try {
      const row = getUserRowByLogin(db, login);
      if (!row) throw new CliError(`No user with the login or email "${login}".`);

      if (flags.has('password-stdin')) {
        const password = (await ctx.io.readStdin()).replace(/\r?\n$/, '');
        const problem = passwordProblem(password);
        if (problem) throw new CliError(PROBLEMS[problem]);
        const hash = await hashPassword(password);
        db.prepare('UPDATE users SET password_hash = ?, must_reset = 0 WHERE id = ?').run(hash, row.id);
        const ended = destroyUserSessions(db, row.id);
        ctx.io.out(`The password of ${row.login} is set. ${ended} session(s) ended.`);
        return EXIT_OK;
      }

      const { token } = createToken(db, row.id, 'reset', { createdBy: null, ttlMs: RESET_TOKEN_MS });
      const stored = getOption<unknown>(db, 'site_url', null);
      const base = ctx.config.publicUrl ?? (typeof stored === 'string' ? stored : '');
      ctx.io.out(tokenLink(base, 'reset', token));
      ctx.io.out(`This link resets the password of ${row.login}. It works once, for 24 hours.`);
      if (base === '') ctx.io.out('Put the site address in front of the path above.');
      return EXIT_OK;
    } finally {
      db.close();
    }
  },
};
