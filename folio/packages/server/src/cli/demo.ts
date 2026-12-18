// `folio demo` (PLAN 13.9): adds the demo media, pages and posts of packages/server/demo/ to a site that is already
// installed, written by the first administrator. It makes no account and sets no password, and it adds them once:
// a second run says so and adds nothing. It builds the app the way the server does (without listening), so the
// content and media services run with the same checks as in the admin.
import { hasUsers } from '../auth/users.js';
import { coreMigrations, migrationStatus } from '../db/migrate.js';
import { getOption } from '../db/options.js';
import { CatalogError, initI18n } from '../i18n/catalogs.js';
import { createLogger } from '../log.js';
import { DEMO_CONTENT_OPTION, addDemoToSite, loadDemoModule, type DemoLoader } from '../runtime/demo.js';
import { initRuntime } from '../runtime/start.js';
import { EXIT_ERROR, EXIT_OK, EXIT_USAGE, openCliDatabase, type CliCommand } from './context.js';

function date(ms: number): string {
  return new Date(ms).toISOString().replace('T', ' ').slice(0, 16);
}

const NOT_INSTALLED = 'Folio is not installed yet. Finish the install wizard first, then run folio demo.';
const already = (at: number): string => `Demo content was added on ${date(at)} (UTC). Nothing was added.`;

/** The command; tests hand in a loader for the seed sources instead of the build. */
export function demoCommand(load: DemoLoader = () => loadDemoModule()): CliCommand {
  return {
    usage: 'demo',
    async run(args, ctx) {
      if (args.length > 0) {
        ctx.io.err('Usage: folio demo');
        return EXIT_USAGE;
      }
      const { config, io } = ctx;
      const db = openCliDatabase(ctx);
      try {
        if (migrationStatus(db, coreMigrations()).pending.length > 0) {
          io.err('The database is older than this Folio. Start Folio once so it migrates, then run folio demo again.');
          return EXIT_ERROR;
        }
        if (!hasUsers(db)) {
          io.err(NOT_INSTALLED);
          return EXIT_ERROR;
        }
        const at = getOption<unknown>(db, DEMO_CONTENT_OPTION, null);
        if (typeof at === 'number') {
          io.out(already(at));
          return EXIT_OK;
        }
        // Warnings and errors of the services go to stderr; the summary goes to stdout.
        const log = createLogger({ level: 'warn', format: config.logFormat }, { area: 'demo' }, (line) => io.err(line));
        initRuntime({ db, config, log });
        try {
          initI18n({ db, log, dataDir: config.dataDir });
        } catch (err) {
          if (err instanceof CatalogError) {
            io.err(err.message);
            return EXIT_ERROR;
          }
          throw err;
        }
        // Loaded here, so the other commands start without the web app.
        const [{ createApp }, { BlockRegistry }, { registerCoreBlocks }] = await Promise.all([
          import('../app.js'),
          import('@folio/shared/registry'),
          import('@folio/shared/blocks'),
        ]);
        const registry = new BlockRegistry();
        registerCoreBlocks(registry);
        createApp({ db, config, log, registry });

        const outcome = await addDemoToSite({ db, config, log }, load);
        if (outcome.status === 'not_installed') {
          io.err(NOT_INSTALLED);
          return EXIT_ERROR;
        }
        if (outcome.status === 'already') {
          io.out(already(outcome.at));
          return EXIT_OK;
        }
        const { pages, posts, media } = outcome.result;
        io.out(`Added ${pages.length} pages, ${posts.length} posts and ${media.length} media files by ${outcome.author.login}.`);
        for (const post of [...pages, ...posts]) {
          const where = post.status === 'published' ? post.link : `(${post.status})`;
          io.out(`  ${post.type === 'page' ? 'page' : 'post'}  ${post.title}  ${where}`);
        }
        io.out('The front page and the other settings are unchanged.');
        return EXIT_OK;
      } finally {
        db.close();
      }
    },
  };
}

export const demo: CliCommand = demoCommand();
