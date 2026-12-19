// `folio demo` (PLAN 13.9): adds the demo media, pages and posts of packages/server/demo/ to a site that is already
// installed, written by the first administrator. It makes no account and sets no password, and it adds them once:
// a second run says so, changes nothing, and names --front-page when Home and Journal are not the front page and the
// posts page. Like the wizard's "Load demo posts", it makes the demo Home the front page and Journal the posts page
// when the site has no front page of its own yet (addDemoToSite).
// `folio demo --front-page` makes them so whatever the site had, also when the demo was added before (then it adds
// nothing and only changes the two settings), and prints both settings before and after. It builds the app the way
// the server does (without listening), so the content and media services run with the same checks as in the admin.
import type { Database } from 'better-sqlite3';
import { hasUsers } from '../auth/users.js';
import { postLink, type PathRow } from '../content/permalink.js';
import { coreMigrations, migrationStatus } from '../db/migrate.js';
import { getOption } from '../db/options.js';
import { CatalogError, initI18n } from '../i18n/catalogs.js';
import { createLogger } from '../log.js';
import { DEMO_CONTENT_OPTION, addDemoToSite, findDemoPages, loadDemoModule, type DemoLoader } from '../runtime/demo.js';
import { initRuntime } from '../runtime/start.js';
import { EXIT_ERROR, EXIT_OK, EXIT_USAGE, openCliDatabase, type CliCommand } from './context.js';

function date(ms: number): string {
  return new Date(ms).toISOString().replace('T', ' ').slice(0, 16);
}

const USAGE = 'demo [--front-page]';
const NOT_INSTALLED = 'Folio is not installed yet. Finish the install wizard first, then run folio demo.';
const already = (at: number): string => `Demo content was added on ${date(at)} (UTC). Nothing was added.`;
const FRONT_PAGE_HINT = 'Run folio demo --front-page to use Home and Journal instead.';

/** The two settings of 5.4 that `--front-page` changes, as translation groups; null for the list of posts. */
interface Reading {
  front: string | null;
  posts: string | null;
}

function group(db: Database, name: string): string | null {
  const value = getOption<unknown>(db, name, null);
  return typeof value === 'string' && value !== '' ? value : null;
}

function reading(db: Database): Reading {
  const front = getOption<unknown>(db, 'front_page', 'posts') === 'page' ? group(db, 'front_page_group') : null;
  return { front, posts: group(db, 'posts_page_group') };
}

/** A page of a translation group, in the default language first; trashed pages count as gone. */
function pageOf(db: Database, translationGroup: string): (PathRow & { title: string }) | undefined {
  return db
    .prepare(
      `SELECT id, type, status, lang, slug, parent_id, published_at, created_at, translation_group, title FROM posts
       WHERE translation_group = ? AND type = 'page' AND status <> 'trash' ORDER BY lang = ? DESC, id LIMIT 1`,
    )
    .get(translationGroup, getOption<unknown>(db, 'default_language', 'en')) as (PathRow & { title: string }) | undefined;
}

function describe(db: Database, translationGroup: string | null, none: string, link: boolean): string {
  if (translationGroup === null) return none;
  const page = pageOf(db, translationGroup);
  if (!page) return 'a page that no longer exists';
  return link ? `${page.title} (${postLink(db, page)})` : `the page "${page.title}"`;
}

/**
 * The line a plain run on a site that has the demo adds when Home and Journal are there but not the front page and
 * the posts page (an older demo site, or an owner's own choice), or null.
 */
function frontPageHint(db: Database): string | null {
  const pages = findDemoPages(db);
  if (!pages) return null;
  const now = reading(db);
  if (now.front === pages.home.translation_group && now.posts === pages.journal.translation_group) return null;
  return `The front page and the posts page stay as they are. ${FRONT_PAGE_HINT}`;
}

/** What `--front-page` did to the front page and the posts page, one line each. */
function changeLines(db: Database, before: Reading, after: Reading): string[] {
  if (before.front === after.front && before.posts === after.posts) {
    return ['Home was already the front page and Journal the posts page. Nothing changed.'];
  }
  const line = (name: string, was: string | null, now: string | null, none: string): string =>
    was === now
      ? `The ${name} stays ${describe(db, now, none, true)}.`
      : `The ${name} was ${describe(db, was, none, false)} and is now ${describe(db, now, none, true)}.`;
  return [
    line('front page', before.front, after.front, 'the list of latest posts'),
    line('posts page', before.posts, after.posts, 'not set'),
    'No other setting changed.',
  ];
}

/** The command; tests hand in a loader for the seed sources instead of the build. */
export function demoCommand(load: DemoLoader = () => loadDemoModule()): CliCommand {
  return {
    usage: USAGE,
    async run(args, ctx) {
      const frontPage = args.length === 1 && args[0] === '--front-page';
      if (args.length > 0 && !frontPage) {
        ctx.io.err(`Usage: folio ${USAGE}`);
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
        if (typeof at === 'number' && !frontPage) {
          io.out(already(at));
          const hint = frontPageHint(db);
          if (hint !== null) io.out(hint);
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

        const before = reading(db);
        const outcome = await addDemoToSite({ db, config, log }, load, frontPage ? 'always' : 'if-unset');
        if (outcome.status === 'not_installed') {
          io.err(NOT_INSTALLED);
          return EXIT_ERROR;
        }
        if (outcome.status === 'pages_missing') {
          io.out(already(outcome.at));
          io.err(
            'The demo Home and Journal were not found: there is no published page with the slug home or journal. ' +
              'The front page and the posts page are unchanged.',
          );
          return EXIT_ERROR;
        }
        if (outcome.status === 'already') {
          io.out(already(outcome.at));
          for (const line of changeLines(db, before, reading(db))) io.out(line);
          return EXIT_OK;
        }
        const { pages, posts, media } = outcome.result;
        io.out(`Added ${pages.length} pages, ${posts.length} posts and ${media.length} media files by ${outcome.author.login}.`);
        for (const post of [...pages, ...posts]) {
          const where = post.status === 'published' ? post.link : `(${post.status})`;
          io.out(`  ${post.type === 'page' ? 'page' : 'post'}  ${post.title}  ${where}`);
        }
        if (frontPage) {
          for (const line of changeLines(db, before, reading(db))) io.out(line);
        } else {
          io.out(
            outcome.homePageSet
              ? 'Home is now the front page and Journal the posts page. No other setting changed.'
              : 'The site already has its own front page, so the front page, the posts page and the other settings are unchanged. ' +
                  FRONT_PAGE_HINT,
          );
        }
        return EXIT_OK;
      } finally {
        db.close();
      }
    },
  };
}

export const demo: CliCommand = demoCommand();
