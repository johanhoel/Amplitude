// Filters (PLAN 9.7): FilterMap is hook name to value, FilterContextMap hook name to context, so that
// `applyFilters<N>(name, value, ctx): Promise<FilterMap[N]>` (3.5) reads as written. Adding a filter means a row
// in 9.7 and an entry in both maps; the hooks test compares them with the plan.
import type { SafeHtml } from '../render/html.js';
import type {
  HeadItem,
  ImageSizeName,
  ImageSources,
  LanguageLinkView,
  MediaInfo,
  MenuItemView,
  PageKind,
  PostQuery,
  PostView,
  RenderContext,
  RenderMode,
} from '../render/types.js';
import type { Block } from '../schema/types.js';
import type { TemplateScope, TemplateSummary } from '../templates/types.js';
import type { PageCtx, TemplateContext } from './page.js';
import type {
  AdminMenuItem,
  CommentInput,
  EncodeOptions,
  FeedItem,
  HealthCheck,
  ImageSizeDef,
  LoginDecision,
  MailMessage,
  Post,
  PostInput,
  PostSummary,
  PrivacyRegistryEntry,
  RequestArea,
  SitemapEntry,
  SpamContext,
  SpamVerdict,
  StoredFile,
  UploadType,
  User,
  Webhook,
  WxrPost,
} from './shapes.js';

/** The context of filters that carry nothing (`{}` in 9.7). */
export type EmptyContext = Record<string, never>;

/** Where a post query runs: a render mode (4.7) for pages, blocks and feeds; `api` for REST lists and api.posts.query. */
export type QueryArea = RenderMode | 'api';

/**
 * What a post query is for: the page kind (8.3; `search` for searches, 13.8), `block` for ctx.data.posts,
 * `feed`, `sitemap`, or `api` for REST lists and api.posts.query.
 */
export type QueryKind = PageKind | 'block' | 'feed' | 'sitemap' | 'api';

/** The value of `post.before_save`. */
export type PostSaveInput = PostInput & { type: string; lang: string };

export interface FilterMap {
  /** Change the input, or throw `api.ValidationError` to reject the save with a 422. */
  'post.before_save': PostSaveInput;
  /** Throw `api.ValidationError` to reject the comment with a 422. */
  'comment.before_save': CommentInput;
  'spam.check': SpamVerdict;
  'query.posts': PostQuery;
  'content.blocks': Block[];
  'block.render': SafeHtml;
  'content.html': SafeHtml;
  'post.excerpt': string;
  'post.permalink': string;
  /** Parts, joined with " - ". */
  'document.title': string[];
  'site.head': HeadItem[];
  'site.body_open': SafeHtml[];
  'site.footer': SafeHtml[];
  'body.class': string[];
  'template.hierarchy': string[];
  'template.context': TemplateContext;
  'part.blocks': Block[];
  'menu.items': MenuItemView[];
  'language_switcher.items': LanguageLinkView[];
  'templates.list': TemplateSummary[];
  'feed.item': FeedItem;
  'sitemap.entries': SitemapEntry[];
  'robots.txt': string;
  'http.headers': Record<string, string>;
  /** Values must match core's check (14.6): https hosts or sha256 hashes. */
  'csp.directives': Record<string, string[]>;
  'response.html': string;
  'media.upload_types': UploadType[];
  /**
   * An `api.HttpError` or `api.ValidationError` rejects the upload with that error. For a type a plugin added,
   * any other error or a timeout rejects it with 415 `unsupported_media_type`.
   */
  'media.before_store': StoredFile;
  'media.image_sizes': ImageSizeDef[];
  'media.encode_options': EncodeOptions;
  'media.image_sources': ImageSources;
  'mail.message': MailMessage;
  'auth.before_login': LoginDecision;
  'auth.login_redirect': string;
  'user.capabilities': string[];
  /** Default true. */
  'auth.app_passwords_allowed': boolean;
  /** The registered exporters in run order; entries may be reordered or dropped, not added. */
  'privacy.exporters': PrivacyRegistryEntry[];
  /** The registered erasers in run order; entries may be reordered or dropped, not added. */
  'privacy.erasers': PrivacyRegistryEntry[];
  /** The `data` of a delivery (9.11). */
  'webhook.payload': unknown;
  /** Meta to set on the imported post. */
  'import.post_meta': Record<string, unknown>;
  /** The primitive capabilities needed. */
  'caps.map_meta': string[];
  'admin.menu': AdminMenuItem[];
  'site_health.checks': HealthCheck[];
}

export interface FilterContextMap {
  'post.before_save': { user: User; isNew: boolean; previous: Post | null };
  'comment.before_save': { post: Post; user: User | null; ip: string };
  'spam.check': SpamContext;
  'query.posts': { area: QueryArea; kind: QueryKind };
  'content.blocks': RenderContext;
  'block.render': RenderContext & { block: Block };
  'content.html': RenderContext & { post: PostView };
  'post.excerpt': { post: Post; lang: string };
  'post.permalink': { post: PostSummary; lang: string };
  'document.title': PageCtx;
  'site.head': PageCtx;
  'site.body_open': PageCtx;
  'site.footer': PageCtx;
  'body.class': PageCtx;
  'template.hierarchy': PageCtx;
  'template.context': PageCtx;
  /** `theme` is the active theme's id. */
  'part.blocks': { area: string; lang: string; theme: string };
  'menu.items': { location: string; lang: string };
  'language_switcher.items': RenderContext;
  'templates.list': { scope: TemplateScope; lang: string };
  'feed.item': { post: Post; lang: string };
  /** `kind`: `posts`, `pages`, a post type name, `terms` or `authors` (13.8). */
  'sitemap.entries': { lang: string; kind: string };
  'robots.txt': EmptyContext;
  'http.headers': { area: RequestArea; status: number; path: string };
  /** Plugins that change only the public site check `area === 'site'`. */
  'csp.directives': { area: RequestArea };
  'response.html': PageCtx & { status: number };
  'media.upload_types': { user: User };
  'media.before_store': { user: User };
  'media.image_sizes': EmptyContext;
  /** `user` is null for regeneration jobs without a user. */
  'media.encode_options': { mime: string; user: User | null };
  'media.image_sources': { media: MediaInfo; size: ImageSizeName };
  'mail.message': { purpose: string };
  /** `user` is null when the login matches no account; `lang` is the login screen's language. */
  'auth.before_login': { login: string; ip: string; user: User | null; lang: string };
  'auth.login_redirect': { user: User };
  'user.capabilities': { user: User };
  'auth.app_passwords_allowed': { user: User };
  'privacy.exporters': { email: string; lang: string };
  'privacy.erasers': { email: string; lang: string };
  'webhook.payload': { webhook: Webhook; event: string };
  /** The parsed WXR item and the new post. */
  'import.post_meta': { wpPost: WxrPost; post: Post };
  'caps.map_meta': { cap: string; user: User | null; object: unknown };
  'admin.menu': { user: User };
  'site_health.checks': { lang: string };
}
