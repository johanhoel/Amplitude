// The demo seed (PLAN 15.4, 16.3). At start, with FOLIO_DEMO=1 and no user yet, index.ts runs the seed in
// packages/server/demo/ in place of the install wizard. On a site that is installed, `folio demo` and the wizard's
// "Load demo posts" add the same media, pages and posts through addDemoToSite, once: the option demo_content_at
// (5.4) records that they were added. Both also make the demo Home the front page and Journal the posts page when
// the site has no front page of its own yet (hasOwnFrontPage); `folio demo --front-page` makes them so in any
// case, also on a site the demo was added to before. The seed lives outside src/ (3.1) and has its own build
// (demo/tsconfig.json, output demo/dist/), so it reaches the content, media and account services through the
// DemoServices object below, never through imports of its own: the server and its tests hand it the same module
// instances they use.
import type { Database } from 'better-sqlite3';
import type { Media, Post, User } from '@folio/shared/hooks';
import type { Role } from '@folio/shared/caps';
import { createUser } from '../auth/invites.js';
import { passwordProblem } from '../auth/passwords.js';
import { getUserById, hasUsers } from '../auth/users.js';
import type { Config } from '../config.js';
import type { PathRow } from '../content/permalink.js';
import { runSavePipeline } from '../content/save.js';
import { getOption, setOption } from '../db/options.js';
import { performInstall } from '../install/wizard.js';
import type { Logger } from '../log.js';
import { importFile } from '../media/upload.js';
import { HttpError } from './errors.js';

/** The services the seed uses, by their 3.5 names where 3.5 names them. */
export interface DemoServices {
  /** The install wizard's transaction (13.2 step 6): options, the language row, the administrator. */
  performInstall: typeof performInstall;
  /** 3.5 `createUser` (auth/invites.ts), for the accounts of the other roles. */
  createUser: typeof createUser;
  /** 3.5 `runSavePipeline` (content/save.ts), for every page and post. */
  runSavePipeline: typeof runSavePipeline;
  /** 3.5 `importFile` (media/upload.ts), for the generated images and the menu file. */
  importFile: typeof importFile;
  setOption: typeof setOption;
  /** The password rules of 14.3, checked before FOLIO_DEMO_PASSWORD goes on every account. */
  passwordProblem: typeof passwordProblem;
}

export interface DemoSeedDeps {
  db: Database;
  config: Config;
  log: Logger;
  services: DemoServices;
  /** The current time; the post dates count back from it. */
  now?: number;
}

export interface DemoSeedResult {
  admin: User;
  /** The login of the account of each role; every one has FOLIO_DEMO_PASSWORD. */
  accounts: Record<Role, string>;
  pages: Post[];
  posts: Post[];
  media: Media[];
}

/** What addDemoContent needs: the seed's dependencies, the author of everything and the language to save in. */
export interface DemoContentDeps extends DemoSeedDeps {
  author: User;
  lang: string;
  /**
   * Make the demo Home the front page and Journal the posts page. addDemoToSite asks for it when the site has no
   * front page of its own yet. Default false.
   */
  setHomePage?: boolean;
}

export interface DemoContentResult {
  pages: Post[];
  posts: Post[];
  media: Media[];
}

/** What packages/server/demo/dist/demo.js exports. */
export interface DemoModule {
  seedDemo(deps: DemoSeedDeps): Promise<DemoSeedResult>;
  addDemoContent(deps: DemoContentDeps): Promise<DemoContentResult>;
}

/** The option (5.4) that records when demo content was added; its presence makes addDemoToSite add nothing. */
export const DEMO_CONTENT_OPTION = 'demo_content_at';

export type DemoLoader = () => Promise<DemoModule>;

/** The built seed, from dist/runtime/ (and src/runtime/ under vitest) up to packages/server/demo/dist/. */
export const DEMO_MODULE_URL = new URL('../../demo/dist/demo.js', import.meta.url);

/** Imports the built seed. Throws an Error naming the build step when it is missing. */
export async function loadDemoModule(url: URL = DEMO_MODULE_URL): Promise<DemoModule> {
  let mod: unknown;
  try {
    mod = await import(url.href);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === 'ERR_MODULE_NOT_FOUND') {
      throw new Error(`FOLIO_DEMO=1, but the demo seed is not built (${url.pathname}). Run npm run build.`, { cause: err });
    }
    throw err;
  }
  const exported = (mod ?? {}) as Partial<DemoModule>;
  const { seedDemo, addDemoContent } = exported;
  if (typeof seedDemo !== 'function' || typeof addDemoContent !== 'function') {
    throw new Error(`${url.pathname} does not export seedDemo and addDemoContent. Run npm run build.`);
  }
  return { seedDemo, addDemoContent };
}

/** The real services, for index.ts. */
export function demoServices(): DemoServices {
  return { performInstall, createUser, runSavePipeline, importFile, setOption, passwordProblem };
}

/** A one-line reason for the log: the error code and the detail paths of a 422. */
export function describeSeedError(err: unknown): string {
  if (err instanceof HttpError) {
    const details = err.details.map((d) => [d.path, d.key, d.issue?.message].filter(Boolean).join(' ')).join('; ');
    return details === '' ? `${err.status} ${err.code}` : `${err.status} ${err.code}: ${details}`;
  }
  return err instanceof Error ? err.message : String(err);
}

/**
 * Seeds the demo site when FOLIO_DEMO=1 and there is no user yet; returns null otherwise. Runs after createApp,
 * which wires the content and media modules, and before the setup code step, which then finds a user and makes no
 * code (15.5 step 7).
 */
export async function seedDemoAtStart(
  deps: Omit<DemoSeedDeps, 'services'> & { services?: DemoServices },
  load: DemoLoader = () => loadDemoModule(),
): Promise<DemoSeedResult | null> {
  if (!deps.config.demo) return null;
  if (hasUsers(deps.db)) {
    deps.log.info('FOLIO_DEMO=1: the site has users already, so no demo content was added');
    return null;
  }
  const mod = await load();
  const result = await mod.seedDemo({ ...deps, services: deps.services ?? demoServices() });
  setOption(deps.db, DEMO_CONTENT_OPTION, deps.now ?? Date.now(), { silent: true });
  deps.log.info('demo content added', {
    pages: result.pages.length,
    posts: result.posts.length,
    media: result.media.length,
    logins: Object.values(result.accounts),
  });
  return result;
}

/** The first administrator who can sign in, else the first administrator. */
export function firstAdministrator(db: Database): User | undefined {
  const row = db
    .prepare("SELECT id FROM users WHERE role = 'administrator' ORDER BY disabled_at IS NOT NULL, id LIMIT 1")
    .get() as { id: number } | undefined;
  return row ? getUserById(db, row.id) : undefined;
}

/**
 * True when the owner has chosen what the front page shows: `front_page` is no longer `posts`, or a front page or
 * posts page is set (5.4). A new site, and one whose owner never changed these settings, has none of them.
 */
export function hasOwnFrontPage(db: Database): boolean {
  return (
    getOption<unknown>(db, 'front_page', 'posts') !== 'posts' ||
    getOption<unknown>(db, 'front_page_group', null) !== null ||
    getOption<unknown>(db, 'posts_page_group', null) !== null
  );
}

/** A demo page as findDemoPages reads it from `posts`. */
export interface DemoPageRow extends PathRow {
  title: string;
}

/**
 * The demo Home and Journal of a site the demo was added to before: the published pages with the slugs the seed
 * gives them, `home` and `journal`, in the default language first. Null when either is missing (trashed,
 * unpublished, deleted or given another slug).
 */
export function findDemoPages(db: Database): { home: DemoPageRow; journal: DemoPageRow } | null {
  const lang = getOption<unknown>(db, 'default_language', 'en');
  const find = db.prepare(
    `SELECT id, type, status, lang, slug, parent_id, published_at, created_at, translation_group, title FROM posts
     WHERE type = 'page' AND status = 'published' AND slug = ? ORDER BY lang = ? DESC, id LIMIT 1`,
  );
  const home = find.get('home', lang) as DemoPageRow | undefined;
  const journal = find.get('journal', lang) as DemoPageRow | undefined;
  return home && journal ? { home, journal } : null;
}

/**
 * When the demo Home becomes the front page and Journal the posts page: `if-unset` only on a site with no front
 * page of its own yet (hasOwnFrontPage), `always` whatever the site had (`folio demo --front-page`).
 */
export type DemoFrontPage = 'if-unset' | 'always';

export type AddDemoOutcome =
  | { status: 'not_installed' }
  | { status: 'already'; at: number; homePageSet: boolean }
  | { status: 'pages_missing'; at: number }
  | { status: 'added'; author: User; result: DemoContentResult; homePageSet: boolean };

/**
 * Adds the demo media, pages and posts to an installed site (`folio demo`, the wizard's "Load demo posts"), by the
 * first administrator, in the default language. Creates no account and sets no password. Adds nothing when the
 * site is not installed or when demo content was added before (demo_content_at). Needs the app built first, like
 * the seed at start. With `frontPage` `if-unset` (the default) the demo Home becomes the front page and Journal the
 * posts page when the site has no front page of its own yet, as in the seed; otherwise both settings stay as the
 * owner set them. With `always` they become Home and Journal in any case, also when the demo was added before:
 * then the pages come from findDemoPages, and `pages_missing` means nothing changed.
 */
export async function addDemoToSite(
  deps: Omit<DemoSeedDeps, 'services'> & { services?: DemoServices },
  load: DemoLoader = () => loadDemoModule(),
  frontPage: DemoFrontPage = 'if-unset',
): Promise<AddDemoOutcome> {
  const { db } = deps;
  if (!hasUsers(db)) return { status: 'not_installed' };
  const at = getOption<unknown>(db, DEMO_CONTENT_OPTION, null);
  if (typeof at === 'number') {
    if (frontPage !== 'always') return { status: 'already', at, homePageSet: false };
    const pages = findDemoPages(db);
    if (!pages) return { status: 'pages_missing', at };
    setOption(db, 'front_page', 'page');
    setOption(db, 'front_page_group', pages.home.translation_group);
    setOption(db, 'posts_page_group', pages.journal.translation_group);
    deps.log.info('demo pages set as the front page and the posts page', { home: pages.home.id, journal: pages.journal.id });
    return { status: 'already', at, homePageSet: true };
  }
  const author = firstAdministrator(db);
  if (!author) return { status: 'not_installed' };
  const lang = getOption<string>(db, 'default_language', 'en');
  const mod = await load();
  const now = deps.now ?? Date.now();
  const homePageSet = frontPage === 'always' || !hasOwnFrontPage(db);
  const result = await mod.addDemoContent({
    ...deps,
    services: deps.services ?? demoServices(),
    author,
    lang: typeof lang === 'string' && lang !== '' ? lang : 'en',
    now,
    setHomePage: homePageSet,
  });
  setOption(db, DEMO_CONTENT_OPTION, now, { silent: true });
  deps.log.info('demo content added', {
    pages: result.pages.length,
    posts: result.posts.length,
    media: result.media.length,
    author: author.login,
    frontPage: homePageSet ? 'demo Home' : 'unchanged',
  });
  return { status: 'added', author, result, homePageSet };
}
