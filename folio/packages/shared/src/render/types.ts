// Renderer contract types (PLAN 4.7) and the view shapes the render context hands to blocks (7.3, 8.3, 8.4).
import type { BlockRegistry } from '../registry/registry.js';
import type { Block, FolioDoc, PostStatus } from '../schema/types.js';
import type { SafeHtml } from './html.js';

export type RenderMode = 'site' | 'editor' | 'preview' | 'feed' | 'email';

/** Image size names: D19 plus the sizes plugins add through media.image_sizes. */
export type ImageSizeName = 'thumbnail' | 'medium' | 'large' | 'xlarge' | 'full' | (string & {});

/** The value of the media.image_sources filter (9.7). `sources` is filled by the image-optimizer plugin. */
export interface ImageSources {
  src: string;
  srcset: string;
  sizes: string;
  width: number;
  height: number;
  sources: { type: string; srcset: string }[];
}

/** What ctx.media() and the media.image_sources context carry. */
export interface MediaInfo {
  id: number;
  url: string;
  mime: string;
  width: number | null;
  height: number | null;
  alt: string;
  /** 0-1, from media.focal_x and focal_y (default 0.5, 0.5). */
  focal: { x: number; y: number };
  sizes: Record<string, { file: string; width: number; height: number; filesize: number }>;
  /** media.variants (5.1): size name -> mime type -> file. */
  variants: Record<string, Record<string, { file: string; filesize: number }>>;
}

/** Theme tokens after the parent and child merge (8.6.2, 8.6.3): ThemeManifest['tokens']. */
export interface ThemeTokens {
  palette: { slug: string; name: string; color: string }[];
  spacing: Record<'xs' | 's' | 'm' | 'l' | 'xl' | '2xl', string>;
  fontFamilies: {
    slug: string;
    name: string;
    stack: string;
    files?: { src: string; weight: string; style: 'normal' | 'italic' }[];
  }[];
  fontSizes: { slug: string; name: string; size: string }[];
  layout: { contentWidth: string; wideWidth: string };
}

/** Post queries (7.3), for ctx.data.posts and api.posts.query. */
export interface PostQuery {
  /** Default 'post'. */
  type?: string | string[];
  /** Default 'published'. */
  status?: PostStatus | PostStatus[];
  /** Default: the language being rendered, else the default language. */
  lang?: string;
  ids?: number[];
  groups?: string[];
  exclude?: number[];
  slug?: string;
  parentId?: number | null;
  authorId?: number | number[];
  terms?: { taxonomy: string; ids: number[]; op?: 'in' | 'and' | 'not' }[];
  /** FTS as in 13.8. */
  search?: string;
  year?: number;
  month?: number;
  day?: number;
  stickyFirst?: boolean;
  orderBy?: 'date' | 'title' | 'modified' | 'menu_order' | 'relevance' | 'id';
  order?: 'asc' | 'desc';
  /** 1-100, default posts_per_page. */
  limit?: number;
  offset?: number;
}

/** 8.4. `html` already writes object-position when a theme crops the image. */
export interface ImageView {
  url: string;
  width: number;
  height: number;
  alt: string;
  srcset: string;
  sizes: string;
  html: SafeHtml;
  focal: { x: number; y: number };
}

export interface TermView {
  id: number;
  name: string;
  slug: string;
  url: string;
  description: string;
}

export interface AuthorView {
  name: string;
  url: string;
  avatarUrl: string | null;
  bio: string;
}

export interface MenuItemView {
  label: string;
  url: string;
  target: string;
  rel: string;
  classes: string;
  current: boolean;
  currentAncestor: boolean;
  children: MenuItemView[];
}

export interface LanguageLinkView {
  code: string;
  name: string;
  url: string;
  hreflang: string;
  current: boolean;
  available: boolean;
}

/**
 * A post as views and blocks see it (8.4). `content` and `passwordForm` are SafeHtml here; the server turns every
 * SafeHtml into a nunjucks SafeString when it builds the template context.
 */
export interface PostView {
  id: number;
  type: string;
  lang: string;
  title: string;
  url: string;
  slug: string;
  excerpt: string;
  content: SafeHtml;
  date: number;
  dateText: string;
  /** For <time datetime>. */
  dateIso: string;
  modified: number;
  author: { name: string; url: string; avatarUrl: string | null };
  featuredImage: ImageView | null;
  terms: Record<string, TermView[]>;
  commentsOpen: boolean;
  commentCount: number;
  protected: boolean;
  passwordForm: SafeHtml | null;
  translations: LanguageLinkView[];
  /** Public meta fields only. */
  meta: Record<string, unknown>;
  layout: string;
  sticky: boolean;
  parent: { title: string; url: string } | null;
}

/** TemplateContext['query']['archive'] (8.4). */
export interface ArchiveView {
  kind: 'category' | 'tag' | 'taxonomy' | 'author' | 'date' | 'post_type';
  title: string;
  description: string;
  term?: TermView;
  author?: AuthorView;
  year?: number;
  month?: number;
  day?: number;
  postType?: string;
}

/** 8.3. A `html` item is written as is; only api.unfiltered() makes one (9.6). */
export type HeadItem =
  | { key: string; tag: 'title'; text: string }
  | { key: string; tag: 'meta' | 'link'; attrs: Record<string, string> }
  | {
      key: string;
      tag: 'script';
      src?: string;
      inline?: string;
      json?: unknown;
      attrs?: Record<string, string>;
      consent?: 'statistics' | 'marketing';
    }
  | { key: string; tag: 'style'; href: string }
  | { key: string; tag: 'html'; html: SafeHtml };

export type PageKind = 'front' | 'home' | 'single' | 'page' | 'archive' | 'search' | '404';

export interface DynamicData {
  posts(q: PostQuery): { items: PostView[]; total: number };
  menu(sel: { location?: string; group?: string }): MenuItemView[];
  /** Translations of ctx.post, or the home pages. */
  languageLinks(): LanguageLinkView[];
  option<T = unknown>(name: string): T;
}

export interface RenderContext {
  mode: RenderMode;
  /** Content language of the document. */
  lang: string;
  /** Intl locale, 'sv-SE'. */
  locale: string;
  /**
   * `homeUrl` is the home page of the language being rendered (`/`, `/sv/`); the server sets it, and blocks fall
   * back to `/` or `/<lang>/` without it.
   */
  site: { title: string; tagline: string; url: string; logoMediaId: number | null; defaultLang: string; homeUrl?: string };
  /** The document being rendered; null for parts and templates. */
  post: PostView | null;
  /**
   * Top-level blocks of that document after content.blocks; for POST /api/v1/blocks/render the saved doc of
   * postId, else [].
   */
  root: Block[];
  /** The site page being rendered, also inside its template parts; null in the editor, feeds and email. */
  page: {
    kind: PageKind;
    path: string;
    post: PostView | null;
    archive?: ArchiveView;
    search?: string;
    /** The request's query string, one string per name; core/post-list reads its page number here. */
    query?: Record<string, string>;
  } | null;
  /** Palette, spacing, fontSizes and widths of the active theme. */
  tokens: ThemeTokens;
  /** The block definitions renderDocument looks types up in. */
  registry: BlockRegistry;
  media(id: number): MediaInfo | undefined;
  imageSources(m: MediaInfo, size: ImageSizeName, sizesAttr?: string): ImageSources;
  resolveLink(href: string): string;
  pattern(ref: string): FolioDoc | undefined;
  /** Server: synchronous SQLite queries; editor: preloaded cache. */
  data: DynamicData;
  /** Theme domain, then 'site'. */
  t(key: string, vars?: Record<string, string | number>): string;
  token(name: string, args?: Record<string, string>): string;
  formatDate(ms: number, style?: 'long' | 'medium' | 'short' | 'iso'): string;
  depth: number;
  seenPatterns: Set<string>;
  /** 'sha256-<base64>' of inline scripts on this page (CSP). */
  scriptHashes: Set<string>;
  /** Asset handles blocks asked for. */
  assets: Set<string>;
  /** Head items blocks add (JSON-LD). */
  head: HeadItem[];
  /** A block can lower the page's cacheability. */
  cache: { maxAgeS?: number; private?: boolean };
  firstImageDone: boolean;
  /** The click-to-load markup of 4.5; plugins (extra-blocks map) use it. */
  embedPlaceholder(e: { provider: string; src: string; url: string; title: string; aspect: string }): SafeHtml;
}

/** Why renderDocument left a block out. */
export interface RenderError {
  blockId: string;
  type: string;
  /** `invalid`: migration or attribute check failed; `failed`: render threw; `timeout`: past timeoutMs. */
  kind: 'invalid' | 'failed' | 'timeout';
  error: unknown;
}

export interface RenderHooks {
  /** Filter content.blocks. */
  blocks?(blocks: Block[], ctx: RenderContext): Promise<Block[]>;
  /** Filter block.render. */
  block?(html: SafeHtml, block: Block, ctx: RenderContext): Promise<SafeHtml>;
  /** Plugin renders, default 2000. */
  timeoutMs?: number;
  /** Called for each block that rendered EMPTY because of an error; the server logs it and writes plugin_errors. */
  onError?(e: RenderError): void;
}
