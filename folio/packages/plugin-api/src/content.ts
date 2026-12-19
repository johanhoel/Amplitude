// Content extension types (PLAN 9.6): post types, taxonomies, meta fields, document panels, tokens and plugin
// blocks. Labels are keys in the plugin's domain, or literal text after '=' for labels people typed (9.5).
import type { FieldSchema } from '@folio/shared/fields';
import type { IconKey } from '@folio/shared/icons';
import type { SafeHtml } from '@folio/shared/render';
import type { RenderContext } from '@folio/shared/render';
import type { BlockCategory, BlockDef, ContainerDef } from '@folio/shared/registry';
import type { Block, FolioDoc, Supports } from '@folio/shared/schema';

/** Literal labels per content language, for labels people typed. */
export type LabelsByLang = Record<string, { singular: string; plural: string }>;

export type PostTypeSupport =
  | 'title'
  | 'editor'
  | 'excerpt'
  | 'featured_image'
  | 'comments'
  | 'revisions'
  | 'author'
  | 'page_attributes'
  | 'templates';

export interface PostTypeDef {
  /** /^[a-z][a-z0-9_]{0,19}$/, not a core type. */
  name: string;
  /**
   * i18n keys, or literal text after '='. The site's archive titles, feeds and breadcrumbs use
   * byLang[page language], else the label; the admin uses byLang[admin language] the same way.
   */
  labels: { singular: string; plural: string; addNew?: string; byLang?: LabelsByLang };
  public: boolean;
  hierarchical: boolean;
  hasArchive: boolean;
  /** First URL segment; not reserved (8.2). */
  rewrite: { slug: string };
  supports: PostTypeSupport[];
  capabilityType: 'post' | 'page';
  taxonomies?: string[];
  menu?: { show: boolean; icon?: IconKey; position?: number };
  /** Default true. */
  translatable?: boolean;
  /** Defaults: `public`. */
  searchable?: boolean;
  inFeeds?: boolean;
  inSitemap?: boolean;
}

export interface TaxonomyDef {
  name: string;
  labels: { singular: string; plural: string; byLang?: LabelsByLang };
  postTypes: string[];
  hierarchical: boolean;
  public: boolean;
  rewrite: { slug: string };
  /** Default manage_categories, edit_posts. */
  capability?: { manage: string; assign: string };
}

/** `api.content.registerMetaFields`. Keys are stored as `<plugin id>.<field name>` in post_meta. */
export interface MetaFieldsDef {
  postTypes: string[] | '*';
  fields: Record<string, FieldSchema>;
}

/** `api.content.registerToken`: an inline token in rich text (4.2). */
export interface TokenDef {
  name: string;
  /** A key. */
  label: string;
  args?: Record<string, FieldSchema>;
  render(args: Record<string, string>, ctx: RenderContext): string;
}

export type AnalysisStatus = 'good' | 'ok' | 'poor';

/**
 * The result of a document panel's `analyze`. Messages come back translated (`api.t(key, vars, input.adminLang)`);
 * the editor shows them as plain text and draws a search result and a share card from `preview`.
 */
export interface Analysis {
  score: AnalysisStatus;
  checks: { id: string; status: AnalysisStatus; message: string }[];
  preview?: { title: string; url: string; description: string; siteName: string; imageUrl: string | null };
}

/**
 * What `analyze` receives. `lang` is the post's content language, `adminLang` the editing person's language, `url`
 * the permalink as it would be after the save, and `html` the document rendered in `preview` mode.
 */
export interface AnalysisInput {
  title: string;
  slug: string;
  excerpt: string;
  doc: FolioDoc;
  text: string;
  meta: Record<string, unknown>;
  lang: string;
  postType: string;
  html: string;
  postId: number;
  url: string;
  adminLang: string;
  featuredMediaId: number | null;
}

export interface DocumentPanelDef {
  id: string;
  title: string;
  postTypes: string[] | '*';
  position?: 'top' | 'bottom';
  /** Registered meta keys, '<id>.<name>'. */
  fields: string[];
  analyze?(input: AnalysisInput): Promise<Analysis> | Analysis;
}

/** A child block in `container.defaultInner`; ids are added on insert. */
export interface DefaultInnerBlock {
  type: string;
  attrs?: Record<string, unknown>;
  inner?: unknown[];
}

/** The render context of a plugin block: the block's id, its rendered children and its raw children. */
export type PluginBlockRenderContext = RenderContext & { blockId: string; inner: SafeHtml; innerBlocks: Block[] };

/**
 * A plugin block (9.6). The attributes, their defaults and the inspector come from `fields`. `A` is the attribute
 * type `render` receives; the plan writes it as `any`, and plugins narrow it here instead.
 */
export interface PluginBlockDef<A extends Record<string, unknown> = Record<string, unknown>> {
  /** The prefix must equal the plugin id. */
  type: `${string}/${string}`;
  title: string;
  description?: string;
  category: BlockCategory;
  icon: IconKey;
  keywords?: string[];
  fields: Record<string, FieldSchema>;
  supports?: Supports;
  translatable?: string[];
  /** JSON only: sent to the admin. */
  container?: Omit<ContainerDef, 'orientation' | 'defaultInner'> & {
    orientation: 'vertical' | 'horizontal';
    defaultInner?: DefaultInnerBlock[];
  };
  allowedParents?: BlockDef['allowedParents'];
  /** Reads data at render time; never cached in the editor. */
  dynamic?: boolean;
  /** Handles registered with api.assets.register. */
  assets?: { style?: string[]; script?: string[] };
  version?: number;
  migrations?: BlockDef['migrations'];
  /** `innerBlocks`: the raw children (containers), [] for leaves. */
  render(attrs: A, ctx: PluginBlockRenderContext): SafeHtml | Promise<SafeHtml>;
}
