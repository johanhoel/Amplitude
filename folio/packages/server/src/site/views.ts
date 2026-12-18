// The view shapes of the template context (PLAN 8.4) built from rows: PostView, ImageView, AuthorView, the menus
// of the theme's locations and the language links. Everything here is synchronous, since blocks read posts and
// menus while they render (4.7 `ctx.data`). URLs are site paths ('/2026/12/harbour-days/'), so a page works
// behind any host name; the canonical link carries the full site URL.
import type { Database } from 'better-sqlite3';
import { imgMarkup, sizesFor, type ImageSlot } from '@folio/shared/blocks';
import type { Post } from '@folio/shared/hooks';
import { formatDate, type Translate } from '@folio/shared/i18n';
import { hreflang } from '@folio/shared/lang';
import { parseInternalLink } from '@folio/shared/util';
import {
  EMPTY,
  safeUrl,
  type AuthorView,
  type ImageSizeName,
  type ImageView,
  type LanguageLinkView,
  type MediaInfo,
  type MenuItemView,
  type PostView,
  type RenderMode,
  type SafeHtml,
  type TermView,
  type ThemeTokens,
} from '@folio/shared/render';
import { metaFieldsFor } from '../content/meta.js';
import { languagePrefix, postPath, type PathRow } from '../content/permalink.js';
import { getPostType, supports } from '../content/post-types.js';
import type { PostRow } from '../content/rows.js';
import { getOption } from '../db/options.js';
import { imageSources, mediaInfo } from '../media/serve.js';
import { authorPath, homePath, withTrailing } from './permalinks.js';

/** What every view builder of one request shares. */
export interface ViewEnv {
  db: Database;
  mode: RenderMode;
  lang: string;
  locale: string;
  timeZone: string;
  dateStyle: 'long' | 'medium' | 'short';
  /** The language's URL prefix: '' or '/sv'. */
  prefix: string;
  slash: boolean;
  tokens: ThemeTokens;
  t: Translate;
}

const EXCERPT_WORDS = 55;

function parseRem(s: string): { n: number; unit: 'rem' | 'px' | 'em' } | null {
  const m = /^(\d+(?:\.\d+)?)(rem|em|px)$/.exec(s.trim());
  return m ? { n: Number(m[1]), unit: m[2] as 'rem' | 'px' | 'em' } : null;
}

/** The slot of a theme image: the wide or content width, split in `cols` columns on desktop (templates.md 2.6). */
export function themeSlot(tokens: ThemeTokens, width: 'wide' | 'content', cols = 1): ImageSlot {
  const cap = parseRem(width === 'wide' ? tokens.layout.wideWidth : tokens.layout.contentWidth);
  return { cap, desktop: 1 / cols, tablet: cols > 1 ? 1 / 2 : 1, mobile: 1 };
}

/** An ImageView of a media item at a size, with `sizes` for its slot; null when the media is gone or not an image. */
export function imageView(env: Pick<ViewEnv, 'mode'>, media: number | MediaInfo, size: ImageSizeName, slot: ImageSlot): ImageView | null {
  const m = typeof media === 'number' ? mediaInfo(media) : media;
  if (!m || !m.mime.startsWith('image/')) return null;
  const src = imageSources(m, size, sizesFor(slot));
  return {
    url: src.src,
    width: src.width,
    height: src.height,
    alt: m.alt,
    srcset: src.srcset,
    sizes: src.sizes,
    html: imgMarkup(src, { mode: env.mode }, { alt: m.alt, eager: false, focal: m.focal }),
    focal: m.focal,
  };
}

/** The `<img>` of an ImageView with the options of `image()` in views (8.4). */
export function imageHtml(env: Pick<ViewEnv, 'mode'>, view: ImageView, o: { className?: string; eager?: boolean; crop?: boolean }): SafeHtml {
  const src = { src: view.url, srcset: view.srcset, sizes: view.sizes, width: view.width, height: view.height, sources: [] };
  const opts: { alt: string; eager: boolean; focal?: { x: number; y: number } | null; className?: string } = {
    alt: view.alt,
    eager: o.eager === true,
    focal: o.crop === false ? null : view.focal,
  };
  if (o.className !== undefined) opts.className = o.className;
  return imgMarkup(src, { mode: env.mode }, opts);
}

/** The words of a text up to a count, with an ellipsis when cut. */
export function wordsOf(text: string, count = EXCERPT_WORDS): string {
  const words = text.replace(/\s+/g, ' ').trim().split(' ').filter((w) => w !== '');
  if (words.length <= count) return words.join(' ');
  return `${words.slice(0, count).join(' ')}…`;
}

/** A row's path in the site (with the language prefix), through the structure of 5.4. */
export function pathOf(db: Database, row: PathRow): string {
  return postPath(db, row);
}

export interface AuthorRow {
  id: number;
  display_name: string;
  nicename: string;
  bio: string;
  avatar_media_id: number | null;
}

export function authorRow(db: Database, id: number | null): AuthorRow | undefined {
  if (id === null) return undefined;
  return db.prepare('SELECT id, display_name, nicename, bio, avatar_media_id FROM users WHERE id = ?').get(id) as AuthorRow | undefined;
}

export function authorView(env: ViewEnv, row: AuthorRow): AuthorView {
  const avatar = row.avatar_media_id === null ? null : mediaInfo(row.avatar_media_id);
  return {
    name: row.display_name,
    url: authorPath(env.prefix, row.nicename, env.slash),
    avatarUrl: avatar && avatar.mime.startsWith('image/') ? imageSources(avatar, 'thumbnail').src : null,
    bio: row.bio,
  };
}

export interface PostViewOptions {
  content?: SafeHtml;
  passwordForm?: SafeHtml | null;
  /** Overrides the row's comment status (the comments view decides on singular pages). */
  commentsOpen?: boolean;
  imageSlot?: ImageSlot;
  imageSize?: ImageSizeName;
}

/** The PostView of 8.4. List items carry no rendered content; the main post of a singular page does. */
export function postView(env: ViewEnv, row: PostRow, post: Post, o: PostViewOptions = {}): PostView {
  const author = authorRow(env.db, row.author_id);
  const date = row.published_at ?? row.created_at;
  const isProtected = row.password_hash !== null;
  const type = getPostType(row.type);
  const excerpt = isProtected ? '' : row.excerpt.trim() !== '' ? row.excerpt.trim() : wordsOf(row.content_text);
  const featured =
    row.featured_media_id !== null ? imageView(env, row.featured_media_id, o.imageSize ?? 'large', o.imageSlot ?? themeSlot(env.tokens, 'wide')) : null;
  let parent: PostView['parent'] = null;
  if (row.parent_id !== null) {
    const p = env.db.prepare("SELECT * FROM posts WHERE id = ? AND status = 'published'").get(row.parent_id) as PostRow | undefined;
    if (p) parent = { title: p.title, url: pathOf(env.db, p) };
  }
  return {
    id: row.id,
    type: row.type,
    lang: row.lang,
    title: row.title.trim() !== '' ? row.title : env.t('post.untitled'),
    url: pathOf(env.db, row),
    slug: row.slug,
    excerpt,
    content: o.content ?? EMPTY,
    date,
    dateText: formatDate(date, env.dateStyle, { locale: env.locale, timeZone: env.timeZone }),
    dateIso: new Date(date).toISOString(),
    modified: row.updated_at,
    author: author ? { name: author.display_name, url: authorPath(env.prefix, author.nicename, env.slash), avatarUrl: authorView(env, author).avatarUrl } : { name: '', url: '', avatarUrl: null },
    featuredImage: featured,
    terms: termViews(env, post.terms),
    commentsOpen: o.commentsOpen ?? (row.comment_status === 'open' && supports(type, 'comments')),
    commentCount: row.comment_count,
    protected: isProtected,
    passwordForm: o.passwordForm ?? null,
    translations: [],
    meta: publicMeta(row.type, post.meta),
    layout: row.layout,
    sticky: row.sticky === 1,
    parent,
  };
}

// Terms ---------------------------------------------------------------------------------------------------------

export interface TermRow {
  id: number;
  taxonomy: string;
  name: string;
  slug: string;
  description: string;
  parent_id: number | null;
}

const MAX_TERM_DEPTH = 10;

/** The archive path of a term: `/<category_base>/<parent>/<slug>/`, `/<tag_base>/<slug>/` (8.2 step 3). */
export function termPath(env: Pick<ViewEnv, 'db' | 'prefix' | 'slash'>, term: TermRow): string {
  const chain = [term.slug];
  if (term.taxonomy === 'category') {
    const get = env.db.prepare('SELECT id, slug, parent_id FROM terms WHERE id = ?');
    const seen = new Set<number>([term.id]);
    let parent = term.parent_id;
    while (parent !== null && !seen.has(parent) && chain.length < MAX_TERM_DEPTH) {
      seen.add(parent);
      const p = get.get(parent) as { id: number; slug: string; parent_id: number | null } | undefined;
      if (!p) break;
      chain.unshift(p.slug);
      parent = p.parent_id;
    }
  }
  const base =
    term.taxonomy === 'category'
      ? getOption<string>(env.db, 'category_base', 'category')
      : term.taxonomy === 'tag'
        ? getOption<string>(env.db, 'tag_base', 'tag')
        : term.taxonomy;
  return withTrailing(`${env.prefix}/${base}/${chain.map((c) => encodeURIComponent(c)).join('/')}`, env.slash);
}

export function termView(env: Pick<ViewEnv, 'db' | 'prefix' | 'slash'>, term: TermRow): TermView {
  return { id: term.id, name: term.name, slug: term.slug, url: termPath(env, term), description: term.description };
}

/** The TermViews of a post's term ids by taxonomy, in the order the ids come. */
function termViews(env: ViewEnv, terms: Record<string, number[]>): Record<string, TermView[]> {
  const ids = Object.values(terms).flat().filter((id) => Number.isInteger(id));
  if (ids.length === 0) return {};
  const rows = env.db
    .prepare(`SELECT id, taxonomy, name, slug, description, parent_id FROM terms WHERE id IN (${ids.map(() => '?').join(', ')})`)
    .all(...ids) as TermRow[];
  const byId = new Map(rows.map((r) => [r.id, r]));
  const out: Record<string, TermView[]> = {};
  for (const [taxonomy, list] of Object.entries(terms)) {
    const views = list.map((id) => byId.get(id)).filter((r): r is TermRow => r !== undefined).map((r) => termView(env, r));
    if (views.length > 0) out[taxonomy] = views;
  }
  return out;
}

/** Meta fields the type registered as `public` (8.4); nothing else reaches a view. */
function publicMeta(type: string, meta: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, field] of Object.entries(metaFieldsFor(type))) if (field.public === true && key in meta) out[key] = meta[key];
  return out;
}

/** `folio:` links (4.6): the post in the page language, else the default language; a term archive; a media file. */
export function resolveFolioLink(env: ViewEnv, href: string): string {
  const link = parseInternalLink(href);
  if (link === null) return '#';
  if (link.kind === 'post') {
    const row = env.db
      .prepare(
        "SELECT * FROM posts WHERE translation_group = ? AND status = 'published' AND lang IN (?, ?) ORDER BY lang = ? DESC, id LIMIT 1",
      )
      .get(link.group, env.lang, defaultLanguageOf(env.db), env.lang) as PostRow | undefined;
    return row ? `${pathOf(env.db, row)}${link.fragment}` : '#';
  }
  if (link.kind === 'media') {
    const m = mediaInfo(link.id);
    return m ? `${m.url}${link.fragment}` : '#';
  }
  const term = env.db.prepare('SELECT id, taxonomy, name, slug, description, parent_id FROM terms WHERE id = ?').get(link.id) as TermRow | undefined;
  return term ? `${termPath(env, term)}${link.fragment}` : '#';
}

function defaultLanguageOf(db: Database): string {
  const v = getOption<string>(db, 'default_language', 'en');
  return typeof v === 'string' && v !== '' ? v : 'en';
}

// Menus ---------------------------------------------------------------------------------------------------------

interface MenuItemRow {
  id: number;
  parent_id: number | null;
  position: number;
  kind: 'custom' | 'home' | 'post' | 'term' | 'post_type_archive' | 'language_switcher';
  post_group: string | null;
  term_id: number | null;
  object_type: string | null;
  url: string;
  label: string;
  target: string;
  rel: string;
  classes: string;
}

/** The menu of a translation group in a language, else in the default language. */
function menuIdOfGroup(db: Database, group: string, lang: string): number | null {
  const def = getOption<string>(db, 'default_language', 'en');
  for (const l of lang === def ? [lang] : [lang, def]) {
    const row = db.prepare('SELECT id FROM menus WHERE translation_group = ? AND lang = ?').get(group, l) as { id: number } | undefined;
    if (row) return row.id;
  }
  return null;
}

function itemTarget(env: ViewEnv, row: MenuItemRow): { url: string; label: string } | null {
  switch (row.kind) {
    case 'custom':
      // Checked like any link a block writes (4.6): no javascript: or data: URLs reach a page.
      return { url: safeUrl(row.url, { resolveLink: (href) => resolveFolioLink(env, href) }), label: row.label };
    case 'home':
      return { url: homePath(env.prefix), label: row.label };
    case 'post': {
      if (row.post_group === null) return null;
      const post = env.db
        .prepare("SELECT * FROM posts WHERE translation_group = ? AND status = 'published' ORDER BY lang = ? DESC, id LIMIT 1")
        .get(row.post_group, env.lang) as PostRow | undefined;
      if (!post) return null;
      return { url: pathOf(env.db, post), label: row.label !== '' ? row.label : post.title };
    }
    case 'term': {
      if (row.term_id === null) return null;
      const term = env.db.prepare('SELECT id, taxonomy, name, slug, description, parent_id FROM terms WHERE id = ?').get(row.term_id) as
        | TermRow
        | undefined;
      if (!term) return null;
      return { url: termPath(env, term), label: row.label !== '' ? row.label : term.name };
    }
    case 'post_type_archive': {
      const type = row.object_type === null ? undefined : getPostType(row.object_type);
      if (!type?.hasArchive || type.rewrite.slug === '') return null;
      return { url: withTrailing(`${env.prefix}/${type.rewrite.slug}`, env.slash), label: row.label };
    }
    case 'language_switcher':
      return null;
  }
}

function samePath(a: string, b: string): boolean {
  const norm = (p: string): string => (p.length > 1 ? p.replace(/\/+$/, '') : p);
  return norm(a) === norm(b);
}

/** The menu group assigned to a theme location (5.4 `menu_locations`), or null. */
function groupOfLocation(db: Database, location: string): string | null {
  const locations = getOption<Record<string, unknown>>(db, 'menu_locations', {});
  const group = locations && typeof locations === 'object' ? locations[location] : undefined;
  return typeof group === 'string' && group !== '' ? group : null;
}

/** The items of the menu at a theme location as a tree (8.4 MenuItemView), at most `depth` levels. */
export function menuItems(env: ViewEnv, location: string, currentPath: string, depth = 3): MenuItemView[] {
  const group = groupOfLocation(env.db, location);
  return group === null ? [] : menuGroupItems(env, group, currentPath, depth);
}

/** The items of a menu named by its translation group (`core/navigation` with `menuGroup`). */
export function menuGroupItems(env: ViewEnv, group: string, currentPath: string, depth = 3): MenuItemView[] {
  const id = menuIdOfGroup(env.db, group, env.lang);
  if (id === null) return [];
  const rows = env.db.prepare('SELECT * FROM menu_items WHERE menu_id = ? ORDER BY position, id').all(id) as MenuItemRow[];
  const byParent = new Map<number | null, MenuItemRow[]>();
  for (const r of rows) {
    const list = byParent.get(r.parent_id) ?? [];
    list.push(r);
    byParent.set(r.parent_id, list);
  }
  const build = (parent: number | null, level: number, seen: Set<number>): MenuItemView[] => {
    if (level > depth) return [];
    const out: MenuItemView[] = [];
    for (const r of byParent.get(parent) ?? []) {
      if (seen.has(r.id)) continue;
      const target = itemTarget(env, r);
      if (!target) continue;
      const children = build(r.id, level + 1, new Set([...seen, r.id]));
      const current = target.url !== '' && target.url !== '#' && samePath(target.url, currentPath);
      out.push({
        label: target.label,
        url: target.url,
        target: r.target === '_blank' ? '_blank' : '',
        rel: r.rel,
        classes: r.classes,
        current,
        currentAncestor: children.some((c) => c.current || c.currentAncestor),
        children,
      });
    }
    return out;
  };
  return build(null, 1, new Set());
}

// Languages -----------------------------------------------------------------------------------------------------

/** The public languages with their home URLs, the current one marked (11.9); translations replace the URLs. */
export function languageLinks(env: ViewEnv, translations: { lang: string; url: string }[] = []): LanguageLinkView[] {
  const rows = env.db.prepare('SELECT code, name FROM languages WHERE public = 1 ORDER BY position, code').all() as { code: string; name: string }[];
  return rows.map((l) => {
    const translated = translations.find((tr) => tr.lang === l.code);
    return {
      code: l.code,
      name: l.name,
      url: translated?.url ?? homePath(languagePrefix(env.db, l.code)),
      hreflang: hreflang(l.code),
      current: l.code === env.lang,
      available: translated !== undefined || l.code === env.lang,
    };
  });
}
