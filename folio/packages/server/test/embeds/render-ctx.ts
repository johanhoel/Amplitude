// A site-mode RenderContext for the embed and demo tests: the core blocks, the English `site` strings the embed
// placeholder reads (templates.md 2.7), media from a lookup function and no dynamic data.
import { embedPlaceholder, registerCoreBlocks } from '@folio/shared/blocks';
import { BlockRegistry } from '@folio/shared/registry';
import { renderDocument, type ImageSources, type MediaInfo, type RenderContext, type RenderError } from '@folio/shared/render';
import type { Block, FolioDoc } from '@folio/shared/schema';

export function coreRegistry(): BlockRegistry {
  const registry = new BlockRegistry();
  registerCoreBlocks(registry);
  return registry;
}

const SITE_EN: Record<string, string> = {
  'embed.notice': 'Content from {provider}. Loading it sends data to {provider}.',
  'embed.load_video': 'Load video',
  'embed.load_audio': 'Load audio',
  'embed.load_map': 'Load map',
  'embed.open': 'Open on {provider}',
  'embed.frame_title': 'Content from {provider}',
};

function t(key: string, vars: Record<string, string | number> = {}): string {
  const text = SITE_EN[key];
  if (text === undefined) return key;
  return text.replace(/\{(\w+)\}/g, (all, name: string) => (name in vars ? String(vars[name]) : all));
}

/** imageSources without sizes: the original file. */
function originalOnly(m: MediaInfo, _size: string, sizesAttr?: string): ImageSources {
  return { src: m.url, srcset: '', sizes: sizesAttr ?? '100vw', width: m.width ?? 0, height: m.height ?? 0, sources: [] };
}

export interface CtxOptions {
  registry?: BlockRegistry;
  media?: (id: number) => MediaInfo | undefined;
  imageSources?: RenderContext['imageSources'];
  root?: Block[];
}

export function siteCtx(o: CtxOptions = {}): RenderContext {
  const ctx: RenderContext = {
    mode: 'site',
    lang: 'en',
    locale: 'en-GB',
    site: { title: 'Birch & Brook', tagline: '', url: 'http://127.0.0.1', logoMediaId: null, defaultLang: 'en' },
    post: null,
    root: o.root ?? [],
    page: { kind: 'page', path: '/', post: null },
    tokens: {
      palette: [],
      spacing: { xs: '0.5rem', s: '0.75rem', m: '1.5rem', l: '2rem', xl: '3rem', '2xl': '4rem' },
      fontFamilies: [],
      fontSizes: [],
      layout: { contentWidth: '42rem', wideWidth: '72rem' },
    },
    registry: o.registry ?? coreRegistry(),
    media: o.media ?? (() => undefined),
    imageSources: o.imageSources ?? originalOnly,
    resolveLink: (href) => (href.startsWith('folio:') ? '/resolved/' : href),
    pattern: () => undefined,
    data: {
      posts: () => ({ items: [], total: 0 }),
      menu: () => [],
      languageLinks: () => [],
      option: <T>(): T => undefined as T,
    },
    t,
    token: () => '',
    formatDate: (ms) => new Date(ms).toISOString().slice(0, 10),
    depth: 0,
    seenPatterns: new Set(),
    scriptHashes: new Set(),
    assets: new Set(),
    head: [],
    cache: {},
    firstImageDone: false,
    embedPlaceholder: (e) => embedPlaceholder(e, ctx),
  };
  return ctx;
}

/** Renders a document in site mode; `errors` lists every block renderDocument left out. */
export async function renderSite(doc: FolioDoc, o: CtxOptions = {}): Promise<{ html: string; errors: RenderError[] }> {
  const errors: RenderError[] = [];
  const ctx = siteCtx({ ...o, root: doc.blocks });
  const out = await renderDocument(doc, ctx, { onError: (e) => errors.push(e) });
  return { html: out.value, errors };
}
