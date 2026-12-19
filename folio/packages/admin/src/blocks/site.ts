// Site blocks in the editor (PLAN 12.6): site-title, site-tagline, site-logo, navigation, language-switcher and
// search render on the client with their own render() from @folio/shared, over a RenderContext built from
// GET /api/v1/editor/context, so a header part edits without a round trip to the server. The markup is split into
// its root element (which takes the block shell's props) and its inner markup, which markup.tsx turns into React
// elements.
import type { BlockDef, BlockRegistry } from '@folio/shared/registry';
import {
  EMPTY,
  type ImageSources,
  type LanguageLinkView,
  type MediaInfo,
  type MenuItemView,
  type RenderContext,
  type ThemeTokens,
} from '@folio/shared/render';
import type { Block } from '@folio/shared/schema';
import { useMemo, type CSSProperties } from 'react';
import type { BlockEditProps } from '../editor/api';
import { useEditor } from '../editor/store/context';
import { defaultsOf, parseStyle, useDef } from './common';

/** The parts of GET /api/v1/editor/context the site blocks read. Anything missing reads as empty. */
interface EditorContextData {
  site?: { title?: unknown; tagline?: unknown; logo?: unknown; homeUrl?: unknown };
  menus?: Record<string, unknown>;
  languages?: unknown;
}

interface MenuNode {
  label?: unknown;
  url?: unknown;
  target?: unknown;
  rel?: unknown;
  classes?: unknown;
  children?: unknown;
}

interface LanguageRow {
  code?: unknown;
  locale?: unknown;
  name?: unknown;
  urlPrefix?: unknown;
  public?: unknown;
  isDefault?: unknown;
}

function str(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function isMediaInfo(value: unknown): value is MediaInfo {
  const m = value as Partial<MediaInfo> | null;
  return typeof m === 'object' && m !== null && typeof m.id === 'number' && typeof m.url === 'string';
}

/** A stored menu tree (MenuItemNode, 7.3) as the view the navigation block renders; nothing is current here. */
export function menuItemsOf(nodes: unknown): MenuItemView[] {
  if (!Array.isArray(nodes)) return [];
  return nodes
    .filter((n): n is MenuNode => typeof n === 'object' && n !== null)
    .map((n) => ({
      label: str(n.label),
      url: str(n.url) || '#',
      target: n.target === '_blank' ? '_blank' : '',
      rel: str(n.rel),
      classes: str(n.classes),
      current: false,
      currentAncestor: false,
      children: menuItemsOf(n.children),
    }));
}

/** The public content languages as switcher links to each language's home page; `lang` is the current one. */
export function languageLinksOf(rows: unknown, lang: string): LanguageLinkView[] {
  if (!Array.isArray(rows)) return [];
  return rows
    .filter((r): r is LanguageRow => typeof r === 'object' && r !== null && typeof (r as LanguageRow).code === 'string')
    .filter((r) => r.public !== false || r.code === lang)
    .map((r) => {
      const code = str(r.code);
      const prefix = str(r.urlPrefix);
      return {
        code,
        name: str(r.name) || code,
        url: r.isDefault === true || prefix === '' ? '/' : `/${prefix}/`,
        hreflang: str(r.locale) || code,
        current: code === lang,
        available: true,
      };
    });
}

/** imageSources over a MediaInfo whose sizes hold upload paths, as the server's does without srcset. */
function editorImageSources(m: MediaInfo, size: string, sizesAttr?: string): ImageSources {
  const stored = size === 'full' ? undefined : m.sizes[size];
  const src = stored ? `/uploads/${stored.file.replace(/^\/+/, '')}` : m.url;
  return {
    src,
    srcset: '',
    sizes: sizesAttr ?? '',
    width: stored?.width ?? m.width ?? 0,
    height: stored?.height ?? m.height ?? 0,
    sources: [],
  };
}

const EMPTY_TOKENS: ThemeTokens = {
  palette: [],
  spacing: { xs: '0.25rem', s: '0.5rem', m: '1rem', l: '1.5rem', xl: '2rem', '2xl': '3rem' },
  fontFamilies: [],
  fontSizes: [],
  layout: { contentWidth: '42rem', wideWidth: '64rem' },
};

/** Site strings the site blocks read, mapped to admin keys of the blocks area (the admin language). */
// i18n-keys: blocks.site.menu blocks.site.language blocks.site.search_label blocks.site.search_button
// i18n-keys: blocks.site.social_email blocks.site.social_rss blocks.site.social_link
const SITE_KEYS: Record<string, string> = {
  'nav.toggle': 'blocks.site.menu',
  'languages.label': 'blocks.site.language',
  'search.label': 'blocks.site.search_label',
  'search.button': 'blocks.site.search_button',
  'social.email': 'blocks.site.social_email',
  'social.rss': 'blocks.site.social_rss',
  'social.link': 'blocks.site.social_link',
};

export interface SiteRenderOptions {
  registry: BlockRegistry;
  /** The content language of the document. */
  lang: string;
  /** GET /api/v1/editor/context, or null while it loads. */
  context: Record<string, unknown> | null;
  /** The theme tokens (EditContext.tokens). */
  tokens: Record<string, unknown>;
  /** The admin t(). */
  t(key: string, vars?: Record<string, string | number>): string;
}

/** The RenderContext the site blocks render with in the editor. */
export function siteRenderContext(o: SiteRenderOptions): RenderContext {
  const data = (o.context ?? {}) as EditorContextData;
  const site = data.site ?? {};
  const logo = isMediaInfo(site.logo) ? site.logo : null;
  const languages = languageLinksOf(data.languages, o.lang);
  const defaultLang = Array.isArray(data.languages)
    ? str((data.languages as LanguageRow[]).find((l) => l.isDefault === true)?.code) || o.lang
    : o.lang;
  const homeUrl = str(site.homeUrl);
  const tokens = typeof o.tokens['palette'] === 'object' ? (o.tokens as unknown as ThemeTokens) : EMPTY_TOKENS;
  return {
    mode: 'editor',
    lang: o.lang,
    locale: o.lang,
    site: {
      title: str(site.title),
      tagline: str(site.tagline),
      url: '',
      logoMediaId: logo?.id ?? null,
      defaultLang,
      ...(homeUrl !== '' ? { homeUrl } : {}),
    },
    post: null,
    root: [],
    page: null,
    tokens,
    registry: o.registry,
    media: (id) => (logo !== null && logo.id === id ? logo : undefined),
    imageSources: editorImageSources,
    resolveLink: (href) => href,
    pattern: () => undefined,
    data: {
      posts: () => ({ items: [], total: 0 }),
      menu: (sel) => menuItemsOf(sel.location !== undefined ? data.menus?.[sel.location] : undefined),
      languageLinks: () => languages,
      option: <T>() => undefined as T,
    },
    t: (key, vars) => {
      const mapped = SITE_KEYS[key];
      return mapped === undefined ? key : o.t(mapped, vars);
    },
    token: (name) => name,
    formatDate: (ms) => new Date(ms).toISOString().slice(0, 10),
    depth: 1,
    seenPatterns: new Set(),
    scriptHashes: new Set(),
    assets: new Set(),
    head: [],
    cache: {},
    firstImageDone: true,
    embedPlaceholder: () => EMPTY,
  };
}

/** A rendered block split into its root element and its inner markup. */
export interface SplitMarkup {
  tag: string;
  className: string;
  id?: string;
  style?: CSSProperties;
  /** Other attributes of the root (aria-label, method), for the record; the editor root does not write them. */
  attrs: Record<string, string>;
  /** The inner markup, with every element child made inert: links, forms and menus do nothing in the canvas. */
  inner: string;
  /** No text and no image, field or button: a site title with no title set. */
  blank: boolean;
}

/**
 * Renders a site block with its definition and splits the result. Null when it renders nothing (an empty tagline,
 * a menu location with no menu).
 */
export function renderSiteBlock(def: BlockDef, block: Block, ctx: RenderContext): SplitMarkup | null {
  const out = def.render(block, ctx, EMPTY);
  if (out instanceof Promise) return null;
  const markup = out.toString().trim();
  if (markup === '') return null;
  const template = document.createElement('template');
  template.innerHTML = markup;
  const root = template.content.firstElementChild;
  if (root === null) return null;
  for (const child of Array.from(root.children)) child.setAttribute('inert', '');
  const attrs: Record<string, string> = {};
  for (const a of Array.from(root.attributes)) attrs[a.name] = a.value;
  const blank = (root.textContent ?? '').trim() === '' && root.querySelector('img, svg, input, button') === null;
  const split: SplitMarkup = { tag: root.tagName.toLowerCase(), className: root.getAttribute('class') ?? '', attrs, inner: root.innerHTML, blank };
  const id = root.getAttribute('id');
  if (id !== null) split.id = id;
  const style = root.getAttribute('style');
  if (style !== null) split.style = parseStyle(style);
  return split;
}

/** The block rendered as the site will show it, from the editor context; null when it renders nothing. */
export function useSiteMarkup(p: Pick<BlockEditProps, 'block' | 'ctx'>): SplitMarkup | null {
  const def = useDef(p.block.type);
  const { registry } = useEditor();
  const { block, ctx } = p;
  return useMemo(() => {
    if (def === undefined) return null;
    const rc = siteRenderContext({ registry, lang: ctx.lang, context: ctx.editor, tokens: ctx.tokens, t: ctx.t });
    try {
      return renderSiteBlock(def, { ...block, attrs: { ...defaultsOf(def), ...block.attrs } }, rc);
    } catch {
      return null;
    }
  }, [def, registry, block, ctx.lang, ctx.editor, ctx.tokens, ctx.t]);
}
