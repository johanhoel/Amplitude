// Types of page templates, patterns, template parts and starter sites (PLAN 10.2 to 10.6).

import type { FolioDoc } from '../schema/index.js';

// Markers (10.6) -------------------------------------------------------------------------------------------

/** `{"$t": "key", "vars"?: {...}}`: the translation of a key in the target language. */
export interface TextMarker { $t: string; vars?: Record<string, string | number> }

/** A marker field: a `$t` marker, or a plain string only without letters ('© ', ' · '). */
export type Marker = string | TextMarker;

/** `{"$media": "art:<name>"}`: a media id, from the art SVG of that name imported once. */
export type MediaMarker = { $media: `art:${string}` };

/** `{"$link": "page:<key>"}`: a link to a starter page; '/' for `home` and '#' otherwise outside starters. */
export type LinkMarker = { $link: `page:${string}` };

/** `{"$date": {"days": n, "time": "HH:MM"}}`: that time in the site timezone, n days after the insert, in ms. */
export type DateMarker = { $date: { days: number; time: string } };

/** A Block (4.1) without `id`; any attribute value may be a marker. */
export interface TemplateBlock {
  type: string;
  v?: number;
  attrs?: Record<string, unknown>;
  inner?: TemplateBlock[];
  $fallback?: TemplateBlock[];            // [] drops the block when its type is not registered
}

// Page templates (10.2) ------------------------------------------------------------------------------------

export type TemplateScope = 'page' | 'post' | 'pattern';
export type TemplateSource = 'core' | 'theme' | 'plugin' | 'user' | 'import';

export interface TemplateSummary {
  id: string;                             // core:<slug> | theme:<id>:<slug> | plugin:<id>:<slug> | user:<uuid>
  scope: TemplateScope;
  name: string;
  description: string;
  category: string;
  layout: string | null;
  lang: string | null;
  thumbnailUrl: string | null;
  source: TemplateSource;
  editable: boolean;
  needs: { plugins: string[] };           // plugins whose blocks have no $fallback and are inactive
}

export interface Template extends TemplateSummary { doc: FolioDoc }

export type PageTemplateCategory =
  | 'landing' | 'business' | 'about' | 'contact' | 'blog' | 'portfolio' | 'food' | 'events'
  | 'personal' | 'nonprofit' | 'education' | 'utility';

/** `templates/pages/<slug>.json`, `themes/<id>/page-templates/<slug>.json`, `plugins/<id>/templates/<slug>.json`. */
export interface PageTemplateFile {
  format: 'folio-page-template';
  version: 1;
  slug: string;
  scope: 'page' | 'post';
  name: Marker;
  description: Marker;
  category: PageTemplateCategory;
  layout?: string;                        // suggested layout key
  requires?: { plugins: string[] };
  blocks: TemplateBlock[];                // blocks without ids; markers allowed (10.6)
}

/** One template in an export file. */
export interface TemplateFileEntry {
  uuid: string;
  scope: TemplateScope;
  synced?: boolean;
  name: string;
  description: string;
  category: string;
  layout?: string;
  lang?: string;
  doc: FolioDoc;
  thumbnail?: string;                     // data:image/jpeg;base64, at most 200 KB
  requires?: { blocks: string[] };
}

/** Export and import: `<name>.folio-template.json`. */
export interface TemplateFile {
  format: 'folio-template';
  version: 1;
  folio: string;                          // the Folio version that wrote it
  exportedAt: string;                     // ISO 8601
  templates: TemplateFileEntry[];
}

// Patterns (10.3) ------------------------------------------------------------------------------------------

export type PatternCategory =
  | 'hero' | 'features' | 'call-to-action' | 'testimonials' | 'pricing' | 'team' | 'gallery' | 'contact'
  | 'text' | 'header' | 'footer' | 'posts';

/** `templates/patterns/`, `themes/<id>/patterns/`, `plugins/<id>/patterns/`. */
export interface PatternFile {
  format: 'folio-pattern';
  version: 1;
  slug: string;
  title: Marker;
  category: PatternCategory;
  keywords?: string[];
  requires?: { plugins: string[] };
  blocks: TemplateBlock[];
}

export interface Pattern {
  id: string;                             // core:<slug> | theme:<id>:<slug> | plugin:<id>:<slug> | user:<uuid> | synced:<group>
  title: string;
  category: string;
  keywords: string[];
  source: TemplateSummary['source'];
  synced: boolean;
  doc: FolioDoc;                          // resolved in the requested language
}

/** A row of `GET /api/v1/patterns`. It carries the doc: the inserter inserts from the list, and there is no
 * route for a single pattern (7.4). */
export type PatternSummary = Pattern;

// Template parts (10.4, 8.6.6) -----------------------------------------------------------------------------

/** `themes/<id>/parts/<area>.json`: the default block tree of a template part area. */
export interface PartFile { v: 1; blocks: TemplateBlock[] }

// Starter sites (10.5) -------------------------------------------------------------------------------------

export type StarterOptionName = 'posts_per_page' | 'site_tagline' | 'date_style' | 'comments_default_open';

export interface StarterPage {
  key: string;
  title: Marker;
  slug: Marker;
  template?: string;                      // a page template id ('core:services'); a page has template or blocks
  blocks?: TemplateBlock[];
  layout?: string;                        // defaults to the template's suggested layout
  front?: true;
  postsPage?: true;
  privacy?: true;
  parent?: string;                        // another page's key
}

export interface StarterPost {
  title: Marker;
  excerpt?: Marker;
  category?: Marker;
  tags?: Marker[];
  featuredMedia?: MediaMarker;
  blocks: TemplateBlock[];
  daysAgo: number;
}

export type StarterMenuItem = ({ page: string } | { custom: string; label: Marker } | { home: true; label?: Marker })
  & { children?: StarterMenuItem[] };

/** `templates/starters/<slug>/starter.json`. */
export interface StarterFile {
  format: 'folio-starter';
  version: 1;
  slug: string;
  name: Marker;
  description: Marker;
  theme: string;                          // must be a bundled theme
  themeSettings?: Record<string, unknown>;
  options?: Partial<Record<StarterOptionName, unknown>>;
  recommendedPlugins?: string[];
  screenshot: string;                     // 'screenshot.jpg' in the starter folder, 1280 px
  pages: StarterPage[];
  posts?: StarterPost[];                  // demo posts
  menus?: Record<string, StarterMenuItem[]>;   // by theme location
  parts?: Record<string, TemplateBlock[]>;     // by area; omitted areas use the theme default
}
