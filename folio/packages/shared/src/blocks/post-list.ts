// `core/post-list` (PLAN 4.5): posts from ctx.data.posts as a grid, a list or a featured layout (the first post
// spans the row). Item titles are `h3` (templates.md 2.5). Featured images load lazily with `sizes` from the slot.
// Pagination reads the request's query string from `page.query` (4.7); without it (the editor, feeds) the list
// renders its first page and no pagination.
import { z } from 'zod';
import type { BlockDef } from '../registry/types.js';
import { attrs, EMPTY, html, joinHtml, type SafeHtml } from '../render/html.js';
import { blockAttrs } from '../render/style.js';
import type { PostQuery, PostView, RenderContext } from '../render/types.js';
import { safeUrl } from '../render/url.js';
import { renderInline } from '../richtext/render.js';
import { boolAttr, enumAttr, inlineAttr, intAttr, modifier, pickStyle, supportsOf } from './common.js';
import { imgMarkup, sizesFor, slotFor } from './images.js';

/** The block type name. */
export const blockType = 'core/post-list';

const STYLE = ['spacing', 'width', 'anchor', 'className', 'hideOn'] as const;

const ids = z.array(z.int().min(1)).max(50).default(() => []);

const SHOW_DEFAULTS = { image: true, date: true, excerpt: true, author: false, categories: false, readMore: false };

export const postListAttrs = z.strictObject({
  postType: z.string().regex(/^[a-z][a-z0-9_-]{0,31}$/).default('post'),
  categories: ids,
  tags: ids,
  authors: ids,
  count: intAttr(1, 24, 6),
  offset: intAttr(0, 100, 0),
  orderBy: enumAttr(['date', 'title', 'modified', 'menu_order'], 'date'),
  order: enumAttr(['desc', 'asc'], 'desc'),
  stickyFirst: boolAttr(true),
  excludeCurrent: boolAttr(true),
  layout: enumAttr(['list', 'grid', 'featured'], 'grid'),
  columns: intAttr(2, 4, 3),
  show: z
    .strictObject({
      image: boolAttr(SHOW_DEFAULTS.image),
      date: boolAttr(SHOW_DEFAULTS.date),
      excerpt: boolAttr(SHOW_DEFAULTS.excerpt),
      author: boolAttr(SHOW_DEFAULTS.author),
      categories: boolAttr(SHOW_DEFAULTS.categories),
      readMore: boolAttr(SHOW_DEFAULTS.readMore),
    })
    .default(() => ({ ...SHOW_DEFAULTS })),
  imageAspect: enumAttr(['16/9', '4/3', '1/1'], '16/9'),
  pagination: boolAttr(false),
  emptyText: inlineAttr(),
  ...pickStyle(STYLE),
});

export type PostListAttrs = z.infer<typeof postListAttrs>;

/** The page of a paginated list from the request query (`?<block id>=<n>`), when the server passes it. */
function currentPage(blockId: string, ctx: RenderContext): number | null {
  const query = ctx.page?.query;
  if (typeof query !== 'object' || query === null) return null;
  const raw: unknown = Object.hasOwn(query, blockId) ? query[blockId] : undefined;
  const n = typeof raw === 'string' && /^[1-9]\d{0,3}$/.test(raw) ? Number(raw) : 1;
  return n;
}

/** The query of a post list (7.3). */
export function postListQuery(a: PostListAttrs, ctx: Pick<RenderContext, 'post'>, page = 1): PostQuery {
  const terms: NonNullable<PostQuery['terms']> = [];
  if (a.categories.length > 0) terms.push({ taxonomy: 'category', ids: a.categories });
  if (a.tags.length > 0) terms.push({ taxonomy: 'tag', ids: a.tags });
  const q: PostQuery = {
    type: a.postType,
    limit: a.count,
    offset: a.offset + (page - 1) * a.count,
    orderBy: a.orderBy,
    order: a.order,
    stickyFirst: a.stickyFirst,
  };
  if (terms.length > 0) q.terms = terms;
  if (a.authors.length > 0) q.authorId = a.authors;
  if (a.excludeCurrent && ctx.post !== null) q.exclude = [ctx.post.id];
  return q;
}

function item(p: PostView, a: PostListAttrs, sizes: string, ctx: RenderContext): SafeHtml {
  const url = safeUrl(p.url, ctx);
  const parts: SafeHtml[] = [];
  const img = a.show.image ? p.featuredImage : null;
  if (img !== null && img.url !== '') {
    const src = { src: img.url, srcset: img.srcset, sizes, width: img.width, height: img.height, sources: [] };
    parts.push(html`<div class="fo-post-list-image">${imgMarkup(src, ctx, { alt: img.alt, eager: false, focal: img.focal })}</div>`);
  }
  parts.push(html`<h3 class="fo-post-list-title"><a href="${url}">${p.title}</a></h3>`);
  const meta: SafeHtml[] = [];
  if (p.sticky && a.stickyFirst) meta.push(html`<span class="fo-post-list-sticky">${ctx.t('post.sticky')}</span>`);
  if (a.show.date && p.dateIso !== '') meta.push(html`<time datetime="${p.dateIso}">${p.dateText}</time>`);
  if (a.show.author && p.author.name !== '') {
    meta.push(html`<span class="fo-post-list-author">${p.author.name}</span>`);
  }
  const cats = a.show.categories ? (p.terms['category'] ?? []) : [];
  if (cats.length > 0) {
    const links = cats.map((t) => html`<a href="${safeUrl(t.url, ctx)}">${t.name}</a>`);
    meta.push(html`<span class="fo-post-list-terms">${joinHtml(links, ', ')}</span>`);
  }
  if (meta.length > 0) parts.push(html`<p class="fo-post-list-meta">${joinHtml(meta, ' ')}</p>`);
  if (a.show.excerpt && p.excerpt !== '') parts.push(html`<p class="fo-post-list-excerpt">${p.excerpt}</p>`);
  if (a.show.readMore) {
    const about = ctx.t('post.read_more_about', { title: p.title });
    parts.push(html`<a class="fo-post-list-more" href="${url}">${ctx.t('post.read_more')}<span class="fo-sr"> ${about}</span></a>`);
  }
  return html`<li${attrs({ class: p.sticky && a.stickyFirst ? 'fo-post-list-item fo-is-sticky' : 'fo-post-list-item' })}>${parts}</li>`;
}

function pager(blockId: string, page: number, total: number, a: PostListAttrs, ctx: RenderContext): SafeHtml {
  const pages = Math.ceil(Math.max(0, total - a.offset) / a.count);
  if (ctx.page === null || pages <= 1) return EMPTY;
  const path = safeUrl(ctx.page.path.split(/[?#]/)[0] ?? '/', ctx);
  const link = (n: number): string => (n === 1 ? path : `${path}?${blockId}=${n}`);
  const prev = page > 1 ? html`<a class="fo-post-list-prev" href="${link(page - 1)}" rel="prev">${ctx.t('pagination.prev')}</a>` : EMPTY;
  const next = page < pages ? html`<a class="fo-post-list-next" href="${link(page + 1)}" rel="next">${ctx.t('pagination.next')}</a>` : EMPTY;
  return html`<nav class="fo-post-list-pagination" aria-label="${ctx.t('pagination.label')}">${prev}${next}</nav>`;
}

/** The block definition. */
export const definition: BlockDef<PostListAttrs> = {
  type: blockType,
  title: 'blocks.post-list.title',
  description: 'blocks.post-list.description',
  category: 'widgets',
  icon: 'newspaper',
  keywords: ['posts', 'latest posts', 'blog', 'news', 'query', 'list'],
  version: 1,
  attrs: postListAttrs,
  defaults: () => postListAttrs.parse({}),
  supports: supportsOf(STYLE),
  richText: { emptyText: { kind: 'inline', placeholder: 'blocks.post-list.empty_placeholder' } },
  translatable: ['emptyText'],
  dynamic: true,
  render(block, ctx) {
    const a = block.attrs;
    const page = a.pagination ? currentPage(block.id, ctx) : null;
    const { items, total } = ctx.data.posts(postListQuery(a, ctx, page ?? 1));
    const cls = [modifier('layout', a.layout, 'grid')].filter((c): c is string => c !== null);
    const style = { '--fo-post-cols': String(a.columns), '--fo-aspect': a.imageAspect };
    const root = blockAttrs(definition, a, { class: cls, style });
    if (items.length === 0) {
      if (a.emptyText.length === 0) return EMPTY;
      return html`<div${root}><p class="fo-post-list-empty">${renderInline(a.emptyText, ctx)}</p></div>`;
    }
    const slot = slotFor(block, ctx);
    // blocks.css: the grid has `columns` columns on a desktop container, two on a tablet and one on a phone.
    const cell = { cap: slot.cap, desktop: slot.desktop / a.columns, tablet: slot.tablet / 2, mobile: slot.mobile };
    const sizes = sizesFor(a.layout === 'list' ? slot : cell);
    const featuredSizes = a.layout === 'featured' ? sizesFor(slot) : sizes;
    const lis = items.map((p, i) => item(p, a, i === 0 ? featuredSizes : sizes, ctx));
    const nav = page === null ? EMPTY : pager(block.id, page, total, a, ctx);
    return html`<div${root}><ul class="fo-post-list-items">${lis}</ul>${nav}</div>`;
  },
};
