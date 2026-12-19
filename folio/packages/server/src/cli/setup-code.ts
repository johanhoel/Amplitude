// `folio setup-code` (PLAN 13.2, 13.9): prints the setup code while the site is not installed.
import { formatSetupCode, readSetupCode } from '../auth/setup-code.js';
import { EXIT_ERROR, EXIT_OK, EXIT_USAGE, openCliDatabase, type CliCommand } from './context.js';

export const setupCode: CliCommand = {
  usage: 'setup-code',
  async run(args, ctx) {
    if (args.length > 0) {
      ctx.io.err('Usage: folio setup-code');
      return EXIT_USAGE;
    }
    const db = openCliDatabase(ctx);
    try {
      const code = readSetupCode(db, ctx.paths.setupCodeFile);
      if (code === null) {
        const installed = db.prepare('SELECT 1 FROM users LIMIT 1').get() !== undefined;
        ctx.io.err(installed ? 'Folio is already set up; there is no setup code.' : 'No setup code yet. Restart Folio to make one.');
        return EXIT_ERROR;
      }
      ctx.io.out(formatSetupCode(code));
      return EXIT_OK;
    } finally {
      db.close();
    }
  },
};
