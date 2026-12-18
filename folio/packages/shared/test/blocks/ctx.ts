// A RenderContext for the core block tests: media in four sizes, the `site` strings in English, a menu, language
// links and posts. Hosts are on the reserved `.test` domain.
import { embedPlaceholder, registerCoreBlocks } from '@folio/shared/blocks';
import { BlockRegistry } from '@folio/shared/registry';
import {
  EMPTY,
  renderDocument,
  type ImageSources,
  type LanguageLinkView,
  type MediaInfo,
  type MenuItemView,
  type PostView,
  type RenderContext,
  type SafeHtml,
} from '@folio/shared/render';
import type { Block } from '@folio/shared/schema';

export const registry = new BlockRegistry();
registerCoreBlocks(registry);

const UPLOADS = '/uploads/2026/03';

function photo(id: number, name: string, width: number, height: number, focal = { x: 0.5, y: 0.5 }): MediaInfo {
  const sizes: MediaInfo['sizes'] = {};
  for (const [size, w] of [
    ['medium', 600],
    ['large', 1200],
    ['xlarge', 1920],
  ] as const) {
    if (w < width) sizes[size] = { file: `${name}-${w}.jpg`, width: w, height: Math.round((height * w) / width), filesize: w * 100 };
  }
  if (width === height) sizes['thumbnail'] = { file: `${name}-150.jpg`, width: 150, height: 150, filesize: 9000 };
  return { id, url: `${UPLOADS}/${name}.jpg`, mime: 'image/jpeg', width, height, alt: `Alt of ${name}`, focal, sizes, variants: {} };
}

export const MEDIA: Record<number, MediaInfo> = {
  1: photo(1, 'harbour', 2400, 1600, { x: 0.3, y: 0.7 }),
  2: photo(2, 'square', 800, 800),
  3: photo(3, 'portrait', 1000, 1500, { x: 0.5, y: 0.2 }),
  4: { id: 4, url: `${UPLOADS}/clip.mp4`, mime: 'video/mp4', width: 1280, height: 720, alt: '', focal: { x: 0.5, y: 0.5 }, sizes: {}, variants: {} },
  5: { id: 5, url: `${UPLOADS}/song.mp3`, mime: 'audio/mpeg', width: null, height: null, alt: '', focal: { x: 0.5, y: 0.5 }, sizes: {}, variants: {} },
  6: { id: 6, url: `${UPLOADS}/annual%20report.pdf`, mime: 'application/pdf', width: null, height: null, alt: '', focal: { x: 0.5, y: 0.5 }, sizes: {}, variants: {} },
  7: { id: 7, url: `${UPLOADS}/logo.png`, mime: 'image/png', width: 480, height: 160, alt: 'Logo', focal: { x: 0.5, y: 0.5 }, sizes: { medium: { file: 'logo-300.png', width: 300, height: 100, filesize: 4000 } }, variants: {} },
};

/** imageSources as the server builds it (13.6): src of the size, every same-ratio size and the original in srcset. */
export function imageSources(m: MediaInfo, size: string, sizesAttr?: string, withSources = false): ImageSources {
  const ratio = (m.width ?? 1) / (m.height ?? 1);
  const chosen = size === 'full' ? undefined : m.sizes[size];
  const dir = m.url.slice(0, m.url.lastIndexOf('/') + 1);
  const src = chosen ? dir + chosen.file : m.url;
  const width = chosen?.width ?? m.width ?? 0;
  const height = chosen?.height ?? m.height ?? 0;
  const entries = Object.values(m.sizes)
    .filter((s) => Math.abs(s.width / s.height - ratio) < 0.02)
    .sort((a, b) => a.width - b.width)
    .map((s) => `${dir}${s.file} ${s.width}w`);
  if (m.width) entries.push(`${m.url} ${m.width}w`);
  const srcset = entries.join(', ');
  return {
    src,
    srcset,
    sizes: sizesAttr ?? `(max-width: ${width}px) 100vw, ${width}px`,
    width,
    height,
    sources: withSources ? [{ type: 'image/avif', srcset: srcset.replace(/\.jpg/g, '.avif') }] : [],
  };
}

/** The English `site` strings the core blocks read. */
export const SITE_EN: Record<string, string> = {
  'embed.notice': 'Content from {provider}. Loading it sends data to {provider}.',
  'embed.load_video': 'Load video',
  'embed.load_audio': 'Load audio',
  'embed.load_map': 'Load map',
  'embed.open': 'Open on {provider}',
  'embed.frame_title': 'Content from {provider}',
  'nav.toggle': 'Menu',
  'menus.primary': 'Main menu',
  'menus.footer': 'Footer menu',
  'languages.label': 'Language',
  'search.label': 'Search',
  'search.button': 'Search',
  'post.read_more': 'Read more',
  'post.read_more_about': 'about {title}',
  'post.sticky': 'Featured',
  'pagination.label': 'Pagination',
  'pagination.prev': 'Previous',
  'pagination.next': 'Next',
  'file.download': 'Download',
  'social.email': 'Email',
  'social.rss': 'RSS feed',
  'social.link': 'Website',
};

export function t(key: string, vars: Record<string, string | number> = {}): string {
  const s = SITE_EN[key];
  if (s === undefined) return key;
  return s.replace(/\{(\w+)\}/g, (all, name: string) => (name in vars ? String(vars[name]) : all));
}

export const MENU: MenuItemView[] = [
  { label: 'Home', url: '/', target: '', rel: '', classes: '', current: true, currentAncestor: false, children: [] },
  {
    label: 'About',
    url: '/about/',
    target: '',
    rel: '',
    classes: 'menu-about',
    current: false,
    currentAncestor: false,
    children: [
      { label: 'Team', url: '/about/team/', target: '', rel: '', classes: '', current: false, currentAncestor: false, children: [] },
      { label: 'History', url: '/about/history/', target: '', rel: '', classes: '', current: false, currentAncestor: false, children: [] },
    ],
  },
  { label: 'Shop', url: 'https://shop.folio.test/', target: '_blank', rel: 'nofollow', classes: '', current: false, currentAncestor: false, children: [] },
];

export const LANGUAGES: LanguageLinkView[] = [
  { code: 'en', name: 'English', url: '/about/', hreflang: 'en', current: true, available: true },
  { code: 'sv', name: 'Svenska', url: '/sv/om/', hreflang: 'sv', current: false, available: true },
  { code: 'fi', name: 'Suomi', url: '/fi/', hreflang: 'fi', current: false, available: false },
];

export function post(id: number, title: string, extra: Partial<PostView> = {}): PostView {
  const m = MEDIA[1] as MediaInfo;
  const src = imageSources(m, 'large');
  return {
    id,
    type: 'post',
    lang: 'en',
    title,
    url: `/${title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}/`,
    slug: title.toLowerCase(),
    excerpt: `Excerpt of ${title}.`,
    content: EMPTY,
    date: Date.UTC(2026, 2, id),
    dateText: `${id} March 2026`,
    dateIso: `2026-03-${String(id).padStart(2, '0')}T09:00:00Z`,
    modified: Date.UTC(2026, 2, id),
    author: { name: 'Ada Writer', url: '/author/ada/', avatarUrl: null },
    featuredImage: { url: src.src, width: src.width, height: src.height, alt: 'Harbour at dusk', srcset: src.srcset, sizes: src.sizes, html: EMPTY, focal: m.focal },
    terms: { category: [{ id: 3, name: 'News', slug: 'news', url: '/category/news/', description: '' }] },
    commentsOpen: false,
    commentCount: 0,
    protected: false,
    passwordForm: null,
    translations: [],
    meta: {},
    layout: 'default',
    sticky: false,
    parent: null,
    ...extra,
  };
}

export const POSTS: PostView[] = [post(3, 'Third post', { sticky: true }), post(2, 'Second post'), post(1, 'First post')];

export interface CtxOptions {
  mode?: RenderContext['mode'];
  root?: Block[];
  page?: RenderContext['page'];
  posts?: PostView[];
  menu?: MenuItemView[];
  languages?: LanguageLinkView[];
  media?: Record<number, MediaInfo>;
  withSources?: boolean;
  site?: Partial<RenderContext['site']>;
  lang?: string;
}

export function makeCtx(o: CtxOptions = {}): RenderContext {
  const media = o.media ?? MEDIA;
  const posts = o.posts ?? POSTS;
  const ctx: RenderContext = {
    mode: o.mode ?? 'site',
    lang: o.lang ?? 'en',
    locale: 'en-GB',
    site: { title: 'Folio Harbour', tagline: 'Boats and books', url: 'https://www.folio.test', logoMediaId: null, defaultLang: 'en', ...o.site },
    post: null,
    root: o.root ?? [],
    page: o.page === undefined ? { kind: 'page', path: '/about/', post: null } : o.page,
    tokens: {
      palette: [],
      spacing: { xs: '0.5rem', s: '0.75rem', m: '1.5rem', l: '2rem', xl: '3rem', '2xl': '4rem' },
      fontFamilies: [],
      fontSizes: [],
      layout: { contentWidth: '42rem', wideWidth: '72rem' },
    },
    registry,
    media: (id) => media[id],
    imageSources: (m, size, sizesAttr) => imageSources(m, size, sizesAttr, o.withSources === true),
    resolveLink: (href) => (href.startsWith('folio:post/') ? '/resolved/' : href.startsWith('folio:') ? '#' : href),
    pattern: () => undefined,
    data: {
      posts: (q) => {
        const exclude = new Set(q.exclude ?? []);
        const all = posts.filter((p) => !exclude.has(p.id));
        const offset = q.offset ?? 0;
        return { items: all.slice(offset, offset + (q.limit ?? 10)), total: all.length };
      },
      menu: () => o.menu ?? MENU,
      languageLinks: () => o.languages ?? LANGUAGES,
      option: <T,>() => undefined as T,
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

/** Renders blocks as a document of their own (ctx.root is the blocks unless the options name one). */
export async function render(blocks: Block | Block[], o: CtxOptions = {}): Promise<string> {
  const list = Array.isArray(blocks) ? blocks : [blocks];
  const ctx = makeCtx({ root: list, ...o });
  const out: SafeHtml = await renderDocument(list, ctx);
  return out.value;
}

let seq = 0;

/** A block with a fixed-format id. */
export function block(type: string, attrs: Record<string, unknown> = {}, inner?: Block[]): Block {
  seq += 1;
  const id = `b_${String(seq).padStart(10, '0')}`;
  return inner === undefined ? { id, type, attrs } : { id, type, attrs, inner };
}

/** Restarts block ids, so golden files do not depend on test order. */
export function resetIds(): void {
  seq = 0;
}
