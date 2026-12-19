// The demo site (PLAN 15.4, 16.3, 17.1). With FOLIO_DEMO=1 the server runs seedDemo at first start in place of the
// install wizard: it installs "Birch & Brook" with one account per role (all with FOLIO_DEMO_PASSWORD), makes its
// art, a menu file and a bell sound, and saves four pages and five posts through the same services the admin uses:
// performInstall, createUser, importFile and runSavePipeline (3.5), handed in by src/runtime/demo.ts.
// addDemoContent puts the same media, pages and posts into a site that is already installed (`folio demo`, the
// wizard's "Load demo posts"), written by one author, with no accounts. Both go through addDemoToSite
// (src/runtime/demo.ts), which asks for Home as the front page and Journal as the posts page, as the seed sets
// them, when the site has no front page of its own yet.
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Role } from '@folio/shared/caps';
import type { Media, Post, PostInput, User } from '@folio/shared/hooks';
import type { DemoContentDeps, DemoContentResult, DemoSeedDeps, DemoSeedResult } from '../src/runtime/demo.js';
import { ART, artJpeg, bellWav, menuPdf } from './art.js';
import { POSTS, aboutDoc, homeDoc, journalDoc, visitDoc, type DemoMedia, type DemoPostSpec } from './content.js';

export type { DemoContentDeps, DemoContentResult, DemoSeedDeps, DemoSeedResult } from '../src/runtime/demo.js';

export const DEMO_SITE = {
  title: 'Birch & Brook',
  tagline: 'Bakery and café by the brook',
  language: 'en',
  /** The site timezone of the screenshots (17.1). */
  timezone: 'Europe/Stockholm',
} as const;

export interface DemoAccount {
  login: string;
  /** First names only (14.9). */
  displayName: string;
  email: string;
}

/** One account per role. The administrator is `demo` (15.4). */
export const DEMO_ACCOUNTS: Readonly<Record<Role, DemoAccount>> = {
  administrator: { login: 'demo', displayName: 'Astrid', email: 'demo@home.example.net' },
  editor: { login: 'demo-editor', displayName: 'Elin', email: 'demo-editor@home.example.net' },
  author: { login: 'demo-author', displayName: 'Jonas', email: 'demo-author@home.example.net' },
  contributor: { login: 'demo-contributor', displayName: 'Nils', email: 'demo-contributor@home.example.net' },
  subscriber: { login: 'demo-subscriber', displayName: 'Maja', email: 'demo-subscriber@home.example.net' },
};

const DAY_MS = 86_400_000;

/** The origin the install would take from the browser: FOLIO_PUBLIC_URL, else the listen address. */
export function demoSiteUrl(config: DemoSeedDeps['config']): string {
  if (config.publicUrl) return config.publicUrl;
  const host = config.host === '0.0.0.0' || config.host === '::' ? 'localhost' : config.host;
  return `http://${host.includes(':') ? `[${host}]` : host}:${config.port}`;
}

/**
 * Seeds the demo site. Expects a migrated database without users, and the app built (createApp wires the content
 * and media modules the services use). Throws on the first refusal; the caller stops the server then.
 */
export async function seedDemo(deps: DemoSeedDeps): Promise<DemoSeedResult> {
  const { config, services } = deps;
  const now = deps.now ?? Date.now();
  const password = config.demoPassword;
  if (password === null) throw new Error('FOLIO_DEMO_PASSWORD is required with FOLIO_DEMO=1');
  const problem = services.passwordProblem(password);
  if (problem) throw new Error(`FOLIO_DEMO_PASSWORD is not accepted as a password (${problem.replace(/_/g, ' ')})`);

  // The administrator, through the install wizard's own transaction (13.2 step 6). Demo sites stay out of search
  // engines: FOLIO_DEMO is never for a public site (15.4).
  const adminAccount = DEMO_ACCOUNTS.administrator;
  const admin = await services.performInstall(
    deps.db,
    {
      wizardLang: DEMO_SITE.language,
      siteTitle: DEMO_SITE.title,
      tagline: DEMO_SITE.tagline,
      language: DEMO_SITE.language,
      timezone: DEMO_SITE.timezone,
      noindex: true,
      login: adminAccount.login,
      email: adminAccount.email,
      displayName: adminAccount.displayName,
      password,
      siteUrl: demoSiteUrl(config),
    },
    now,
  );

  const users: Record<Role, User> = { administrator: admin } as Record<Role, User>;
  for (const role of ['editor', 'author', 'contributor', 'subscriber'] as const) {
    const account = DEMO_ACCOUNTS[role];
    const { user } = await services.createUser(
      { login: account.login, email: account.email, role, displayName: account.displayName, password },
      admin,
      { invite: false, mail: false },
    );
    users[role] = user;
  }

  const content = await saveDemoContent(deps, (role) => users[role], DEMO_SITE.language, now);
  setDemoHomePages(deps, content);

  const accounts = Object.fromEntries(Object.entries(DEMO_ACCOUNTS).map(([role, account]) => [role, account.login])) as Record<Role, string>;
  return { admin, accounts, pages: content.pages, posts: content.posts, media: content.media };
}

/**
 * The demo media, pages and posts for a site that is already installed, all by `deps.author` and in `deps.lang`
 * (the site's default language; the text stays English). Adds no account. The front page and the posts page stay
 * as the site has them, unless `deps.setHomePage` asks for Home and Journal.
 */
export async function addDemoContent(deps: DemoContentDeps): Promise<DemoContentResult> {
  const content = await saveDemoContent(deps, () => deps.author, deps.lang, deps.now ?? Date.now());
  if (deps.setHomePage === true) setDemoHomePages(deps, content);
  return { pages: content.pages, posts: content.posts, media: content.media };
}

/**
 * A static front page with the journal as the posts page (5.4, 8.2). Without them the four pages are linked from
 * nowhere on a new site: the front page lists posts, and the base theme has no menu until phase 2.
 */
function setDemoHomePages(deps: Pick<DemoSeedDeps, 'db' | 'services'>, content: SavedContent): void {
  deps.services.setOption(deps.db, 'front_page', 'page');
  deps.services.setOption(deps.db, 'front_page_group', content.home.translationGroup);
  deps.services.setOption(deps.db, 'posts_page_group', content.journal.translationGroup);
}

interface SavedContent extends DemoContentResult {
  home: Post;
  journal: Post;
}

/** Imports the media, then saves the pages and posts in `lang`, each by the account `authorOf` gives for its role. */
async function saveDemoContent(
  deps: Pick<DemoSeedDeps, 'config' | 'services'>,
  authorOf: (role: DemoPostSpec['author']) => User,
  lang: string,
  now: number,
): Promise<SavedContent> {
  const { services } = deps;
  const admin = authorOf('administrator');
  const media = await importDemoMedia(deps, admin);
  const ids: DemoMedia = {
    hero: mediaId(media, 0),
    autumn: mediaId(media, 1),
    dusk: mediaId(media, 2),
    menuPdf: mediaId(media, 3),
    bell: mediaId(media, 4),
  };

  const save = async (input: PostInput & { type: string }, user: User): Promise<Post> => {
    const { post } = await services.runSavePipeline({ ...input, lang }, user);
    return post;
  };
  const page = (title: string, slug: string, menuOrder: number, doc: PostInput['doc'], extra: PostInput = {}): Promise<Post> =>
    save({ type: 'page', title, slug, status: 'published', menuOrder, doc, commentStatus: 'closed', ...extra }, admin);

  const visit = await page('Visit us', 'visit', 2, visitDoc(), { excerpt: 'Where we are and how to get here.' });
  const about = await page('About us', 'about', 1, aboutDoc(ids, { visit: visit.translationGroup }), {
    excerpt: 'Who bakes the bread.',
  });
  const journal = await page('Journal', 'journal', 3, journalDoc());

  const posts: Post[] = [];
  for (const spec of POSTS) {
    const published = spec.status === 'published';
    const input: PostInput & { type: string } = {
      type: 'post',
      title: spec.title,
      excerpt: spec.excerpt,
      status: spec.status,
      doc: spec.doc(ids),
      commentStatus: 'open',
      ...(published ? { publishedAt: now - spec.daysAgo * DAY_MS } : {}),
      ...(spec.sticky ? { sticky: true } : {}),
      ...(spec.featured ? { featuredMediaId: ids[spec.featured] } : {}),
    };
    posts.push(await save(input, authorOf(spec.author)));
  }
  const menuPost = posts.find((post, index) => POSTS[index]?.key === 'menu');
  if (!menuPost) throw new Error('the menu post was not saved');

  const home = await page(
    'Home',
    'home',
    0,
    homeDoc(ids, {
      about: about.translationGroup,
      visit: visit.translationGroup,
      journal: journal.translationGroup,
      menuPost: menuPost.translationGroup,
    }),
    { layout: 'full-width' },
  );
  return { pages: [home, about, visit, journal], posts, media, home, journal };
}

function mediaId(media: readonly Media[], index: number): number {
  const item = media[index];
  if (!item) throw new Error(`demo media ${index} is missing`);
  return item.id;
}

/** The three landscapes, the menu PDF and the bell, written to a temporary folder and imported (3.5 importFile). */
async function importDemoMedia(deps: Pick<DemoSeedDeps, 'config' | 'services'>, admin: User): Promise<Media[]> {
  const tmpRoot = join(deps.config.dataDir, 'tmp');
  await mkdir(tmpRoot, { recursive: true });
  const tmp = await mkdtemp(join(tmpRoot, 'demo-'));
  try {
    const files: Array<{ name: string; data: Buffer; title: string; alt: string }> = [];
    for (const spec of ART) files.push({ name: spec.name, data: await artJpeg(spec), title: spec.title, alt: spec.alt });
    files.push({
      name: 'autumn-menu.pdf',
      title: 'The autumn menu',
      alt: '',
      data: menuPdf('Birch & Brook: the autumn menu', [
        'Pumpkin soup with rye bread ........ 95',
        'Apple cake with cream .............. 55',
        'Cardamom bun ....................... 35',
        'Filter coffee ...................... 30',
        '',
        'Open Tuesday to Sunday. Closed on Mondays.',
      ]),
    });
    files.push({ name: 'shop-bell.wav', title: 'The shop bell', alt: '', data: bellWav() });

    const media: Media[] = [];
    for (const file of files) {
      const path = join(tmp, file.name);
      await writeFile(path, file.data);
      media.push(await deps.services.importFile(path, { title: file.title, alt: file.alt, originalName: file.name }, admin));
    }
    return media;
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
}
