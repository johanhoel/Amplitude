// The plugin API object (PLAN 9.6). Parts whose comment names a `uses` value throw `<id> did not declare "<use>"`
// when the manifest lacks it (API_PART_USES in manifest.ts); the rest are always there. Every title, label,
// message and notice text a plugin hands to core is a key in its own domain, or literal text after '='.
import type { Role } from '@folio/shared/caps';
import type {
  ActionFn,
  ActionMap,
  FilterFn,
  FilterMap,
  HookOptions,
  Language,
  MailMessage,
  Media,
  MediaQuery,
  Post,
  PostSummary,
  SpamContext,
  SpamVerdict,
  Term,
  User,
} from '@folio/shared/hooks';
import type { PublicIcon, SocialService } from '@folio/shared/icons';
import type { PostQuery, RenderContext, SafeHtml, html as htmlTag } from '@folio/shared/render';
import type { Inline, ListJSON, Paragraphs } from '@folio/shared/richtext';
import type { Block } from '@folio/shared/schema';
import type BetterSqlite3 from 'better-sqlite3';
import type sanitizeHtml from 'sanitize-html';
import type sharp from 'sharp';
import type { z } from 'zod';
import type {
  AdminPage,
  CommandDef,
  NoticeDef,
  ResourceDef,
  ResourceHandle,
  WidgetDef,
} from './admin.js';
import type { AssetDef, EnqueuedAssetDef, InlineAssetDef } from './assets.js';
import type {
  DocumentPanelDef,
  MetaFieldsDef,
  PluginBlockDef,
  PostTypeDef,
  TaxonomyDef,
  TokenDef,
} from './content.js';
import type { HttpError, ValidationError } from './errors.js';
import type { ApiRouteDef, MiddlewareDef, PublicRouteDef } from './routes.js';
import type {
  ChallengeDef,
  ConsentManagerDef,
  ConsentRecord,
  EraserDef,
  ExporterDef,
  JobHandler,
  Logger,
  MailResult,
  MailTransport,
  RestoreSource,
  TextActionDef,
  TranslationProvider,
  WebhookEventDef,
} from './services.js';

/** sanitize-html options, for `api.sanitize` with a policy of the plugin's own. */
export type SanitizePolicy = sanitizeHtml.IOptions;

/** The better-sqlite3 handle of `api.db`. Only p_<id>_ tables, by contract (5.3). */
export type PluginDatabase = BetterSqlite3.Database;

/** The value `api.richtext` renders: rich text as stored (4.2). */
export type RichTextInput = Inline | Paragraphs | ListJSON;

export type DateStyle = 'long' | 'medium' | 'short' | 'iso';

/** `api.http.fetch` options: fetch's own plus a timeout (default 10 s) and a size cap (default 5 MB). */
export type PluginFetchInit = RequestInit & { timeoutMs?: number; maxBytes?: number };

/** A schemaless JSON collection in plugin_records (`api.storage.collection`). */
export interface PluginCollection<T> {
  insert(d: T): number;
  get(id: number): T | null;
  update(id: number, d: T): void;
  list(o: { limit: number; offset: number; order?: 'asc' | 'desc' }): {
    rows: (T & { id: number; createdAt: number })[];
    total: number;
  };
  delete(id: number): void;
  /** Returns the number of records deleted. */
  deleteOlderThan(ms: number): number;
}

export interface PluginApi {
  readonly id: string;
  readonly version: string;
  readonly folioVersion: string;
  /** debug, info, warn, error(msg, fields?). */
  log: Logger;
  z: typeof z;
  /** A key in the plugin's domain, in `lang` (default: the language of the current request or the site's). */
  t(key: string, vars?: Record<string, string | number>, lang?: string): string;
  html: typeof htmlTag;
  escape(s: string): string;
  safeUrl(href: string, lang?: string): string;
  sanitize(html: string, policy: 'post' | SanitizePolicy): string;
  /** stringify guards cells starting with = + - @ with a quote. */
  csv: { parse(text: string): string[][]; stringify(rows: unknown[][]): string };
  /** The rules of 11.5 (@folio/shared/lang). */
  slugify(text: string, lang?: string): string;
  format: {
    /** Site timezone; 'iso' gives the calendar date, YYYY-MM-DD. */
    date(ms: number, style?: DateStyle, lang?: string): string;
    /** Formats a `date` field value (YYYY-MM-DD) as that calendar day, with no timezone shift. */
    day(isoDate: string, style?: Exclude<DateStyle, 'iso'>, lang?: string): string;
    number(n: number, lang?: string): string;
  };
  /** Entries: IPv4, IPv6 or CIDR; an IPv4-mapped IPv6 address matches IPv4 (@folio/shared/util). */
  net: { ipInList(ip: string, list: string[]): boolean; isIpOrCidr(s: string): boolean };
  richtext: {
    /** renderInline (4.2). */
    render(value: RichTextInput, ctx?: RenderContext): SafeHtml;
    /** textOf (4.2). */
    text(value: RichTextInput): string;
    /** Plain text of translatable attributes, in document order. */
    blocksText(blocks: Block[]): string;
  };
  /**
   * uses 'unfiltered'. Returns `html` unchanged when the user `savedBy` exists, is not disabled and has
   * unfiltered_html at the time of the call; otherwise the result of the `post` sanitize policy.
   */
  unfiltered(html: string, savedBy: number | null): SafeHtml;
  ValidationError: typeof ValidationError;
  HttpError: typeof HttpError;

  /**
   * `fn` is wrapped in NoInfer so the hook name alone picks the types; an async filter that returns an object
   * literal then keeps its literal types (`verdict: 'spam'`).
   */
  hooks: {
    addFilter<K extends keyof FilterMap>(name: K, fn: NoInfer<FilterFn<K>>, opts?: HookOptions): () => void;
    addAction<K extends keyof ActionMap>(name: K, fn: NoInfer<ActionFn<K>>, opts?: HookOptions): () => void;
    /** The plugin's own hooks are named '<id>.<name>'. */
    applyFilters<T>(name: string, value: T, ctx?: unknown): Promise<T>;
    doAction(name: string, payload?: unknown): Promise<void>;
  };

  // Read helpers over core data (always there).
  posts: {
    get(id: number): Post | null;
    byGroup(group: string, lang?: string): Post | null;
    query(q: PostQuery): { items: Post[]; total: number };
    permalink(p: Post, lang?: string): string;
    ancestors(id: number): PostSummary[];
    textOf(p: Post): string;
    getMeta(id: number, key: string): unknown;
    setMeta(id: number, key: string, value: unknown): void;
  };
  terms: {
    get(id: number, lang?: string): Term | null;
    list(taxonomy: string, lang?: string): Term[];
    ofPost(postId: number, taxonomy: string, lang?: string): Term[];
  };
  users: {
    get(id: number): User | null;
    /** Ignores case. */
    byEmail(email: string): User | null;
    /** Ignores case. */
    byLogin(login: string): User | null;
    can(user: User, cap: string, object?: unknown): boolean;
    /** limit 1-500, default 100, ordered by id. */
    list(q?: { role?: Role | Role[]; includeDisabled?: boolean; limit?: number; offset?: number }): {
      items: User[];
      total: number;
    };
    /** Keys are stored as '<id>.<key>'. */
    meta: {
      get(userId: number, key: string): unknown;
      set(userId: number, key: string, v: unknown): void;
      delete(userId: number, key: string): void;
    };
  };
  options: { get<T = unknown>(name: string, lang?: string): T };
  languages: { list(): Language[]; default(): string };
  urls: {
    absolute(path: string): string;
    home(lang?: string): string;
    admin(path: string): string;
    public(path: string, lang?: string): string;
    asset(path: string): string;
  };
  site: {
    /**
     * Runs the whole site pipeline as an anonymous GET: middleware, hooks and response.page_sent, like a visitor.
     * request.finished reports ip 127.0.0.1 and userAgent 'Folio/<version> (internal)'.
     */
    renderPath(path: string): Promise<{ status: number; html: string }>;
    /** Absolute URLs. */
    sitemapUrls(): Promise<string[]>;
  };
  /** HMAC-SHA256(site_secret, '<id>:<purpose>'). */
  secret(purpose: string): Buffer;
  crypto: { seal(text: string): string; open(sealed: string): string | null };
  antiforgery: {
    issue(purpose: string): string;
    verify(token: string, purpose: string, o?: { minAgeMs?: number; maxAgeMs?: number }): boolean;
    /** ms since issue; null when not valid. */
    age(token: string, purpose: string): number | null;
  };
  /**
   * Inline SVG from @folio/shared/icons (iconSvg); aria-hidden unless a label is given. `set: 'social'` picks the
   * brand shape for a name that is both a PublicIcon and a SocialService (`x`).
   */
  icons: { svg(name: PublicIcon | SocialService, o?: { size?: number; label?: string; set?: 'public' | 'social' }): SafeHtml };
  /** Runs core checks, then the spam.check filter. */
  spam: { check(c: SpamContext): Promise<SpamVerdict> };
  /**
   * No core table (D62): fires audit.logged {source, action, target, detail, userId, ip} and writes a JSON log
   * line at info level.
   */
  audit: { log(action: string, target?: string, detail?: string, userId?: number | null): void };

  /** uses 'blocks'. */
  blocks: { register<A extends Record<string, unknown> = Record<string, unknown>>(def: PluginBlockDef<A>): void };
  /** uses 'content'. */
  content: {
    registerPostType(d: PostTypeDef): () => void;
    registerTaxonomy(d: TaxonomyDef): () => void;
    registerMetaFields(d: MetaFieldsDef): () => void;
    registerDocumentPanel(d: DocumentPanelDef): () => void;
    registerToken(d: TokenDef): () => void;
  };
  /** `api` uses 'routes.api', `public` uses 'routes.public'. */
  routes: { api(d: ApiRouteDef): void; public(d: PublicRouteDef): void };
  /** uses 'middleware'. */
  middleware: { use(d: MiddlewareDef): void };
  /** uses 'assets'. */
  assets: { register(d: AssetDef): void; enqueue(d: EnqueuedAssetDef): void; inline(d: InlineAssetDef): void };
  /** uses 'admin'. Command ids are '<plugin>.<name>' (13.17). */
  admin: {
    addPage(p: AdminPage): void;
    addDashboardWidget(w: WidgetDef): void;
    addNotice(n: NoticeDef): () => void;
    registerCommand(c: CommandDef): void;
  };
  /** uses 'resources'. */
  resources: { define<T>(d: ResourceDef<T>): ResourceHandle<T> };
  /** uses 'settings'. `get` merges stored values over the manifest defaults. */
  settings: {
    get<T>(lang?: string): T;
    set(patch: Record<string, unknown>, lang?: string): void;
    onChange(fn: (values: unknown) => void): () => void;
  };
  /** uses 'storage'. */
  storage: {
    kv: {
      get<T>(k: string): T | undefined;
      set(k: string, v: unknown, ttlS?: number): void;
      delete(k: string): void;
      incr(k: string, by?: number, ttlS?: number): number;
    };
    collection<T>(name: string): PluginCollection<T>;
  };
  /** uses 'db'. */
  db: PluginDatabase;
  /** uses 'files'. /data/plugin-data/<id>/; `path` is checked with within(). */
  files: { dir: string; path(rel: string): string };
  /** uses 'media'. */
  media: {
    get(id: number): Media | null;
    list(q: MediaQuery): { items: Media[]; total: number };
    sharp: typeof sharp;
    filePath(file: string): string;
    regenerate(id: number): Promise<void>;
    writeVariant(id: number, size: string, mime: string, data: Buffer): Promise<void>;
    importFile(data: Buffer, o: { name: string; alt?: string; title?: string }): Promise<Media>;
  };
  /** uses 'jobs'. */
  jobs: {
    define(kind: string, handler: JobHandler): void;
    enqueue(kind: string, payload?: unknown, o?: { userId?: number; lang?: string }): number;
  };
  /** uses 'tasks'. `schedule`: 'every:<seconds>' (at least 60), 'daily:HH:MM' or 'weekly:<1-7>:HH:MM'. */
  tasks: {
    /** Calling it again with the same name replaces the schedule. */
    schedule(name: string, schedule: string, fn: () => Promise<void>): void;
    unschedule(name: string): void;
  };
  /** uses 'mail'. */
  mail: { send(m: MailMessage): Promise<MailResult> };
  /** uses 'mail.transport'. */
  mailTransport: { register(t: MailTransport): void; unregister(id: string): void };
  /** uses 'http'. http and https only, at most 3 redirects, no link-local addresses (9.11). */
  http: { fetch(url: string, init?: PluginFetchInit): Promise<Response> };
  /** uses 'auth'. */
  auth: { registerChallenge(d: ChallengeDef): void };
  /** uses 'translation'. */
  translation: { registerProvider(p: TranslationProvider): void };
  consent: {
    /** uses 'consent'. */
    registerManager(d: ConsentManagerDef): void;
    /** Needs no use: writes core's consent_log (5.1) with source = the plugin id. */
    record(r: ConsentRecord): void;
  };
  /** uses 'privacy'. */
  privacy: {
    registerExporter(d: ExporterDef): void;
    registerEraser(d: EraserDef): void;
  };
  /** uses 'webhooks'. */
  webhooks: {
    registerEvent(d: WebhookEventDef): void;
    /** Queues deliveries after the current transaction commits; throws for a name this plugin did not register. */
    emit(name: string, payload: unknown): void;
  };
  /** uses 'editor'. */
  editor: { registerTextAction(d: TextActionDef): void };
  /** uses 'core.backup'. */
  core: {
    backupDatabase(dest: string): Promise<void>;
    stageRestore(o: RestoreSource): Promise<void>;
    requestRestart(reason: string): void;
    dataDir: string;
  };
}
