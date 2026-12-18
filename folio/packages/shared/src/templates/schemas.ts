// zod schemas of the template files (PLAN 10.2 to 10.7). `scripts/check-templates.mjs` parses every page
// template, pattern, part and starter file with them (templates.md 10), and template import parses export files.
// Custom issues carry `params.code`, which zodIssueMessage (@folio/shared/fields) turns into the admin key
// `server.validation.<code>`; their English `message` is for the check script and developers.
//
// What these schemas cannot see is left to their callers: whether a block type is registered, which attribute
// paths are translatable (literal text there is a check-templates rule), whether a `$t` key exists, and the save
// pipeline (4.9) an imported doc goes through.

import { z } from 'zod';
import { LANGUAGE_CODE_RE } from '../lang/codes.js';
import { BLOCK_TYPE_RE, LIMITS, folioDocSchema } from '../schema/index.js';
import { TEMPLATE_SLUG_RE, parseTemplateId } from './ids.js';
import { TEMPLATE_LIMITS } from './limits.js';
import type {
  DateMarker, LinkMarker, Marker, MediaMarker, PageTemplateCategory, PageTemplateFile, PartFile, PatternCategory,
  PatternFile, StarterFile, StarterMenuItem, TemplateBlock, TemplateFile, TextMarker,
} from './types.js';

export const PAGE_TEMPLATE_CATEGORIES = [
  'landing', 'business', 'about', 'contact', 'blog', 'portfolio', 'food', 'events', 'personal', 'nonprofit',
  'education', 'utility',
] as const satisfies readonly PageTemplateCategory[];

export const PATTERN_CATEGORIES = [
  'hero', 'features', 'call-to-action', 'testimonials', 'pricing', 'team', 'gallery', 'contact', 'text',
  'header', 'footer', 'posts',
] as const satisfies readonly PatternCategory[];

const KEY_RE = /^[a-z0-9_-]+(\.[a-z0-9_-]+)*$/;                // text keys (templates.md 9.2)
const ART_RE = /^art:[a-z0-9][a-z0-9-]{0,63}$/;
const PAGE_LINK_RE = /^page:[a-z0-9][a-z0-9-]{0,63}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const AREA_RE = /^[a-z][a-z0-9-]{0,31}$/;                      // part areas and menu locations
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LETTER_RE = /\p{L}/u;
const MARKER_KEYS = ['$t', '$media', '$link', '$date'] as const;

function addIssue(ctx: z.RefinementCtx, code: string, message: string, path: PropertyKey[], input: unknown): void {
  ctx.addIssue({ code: 'custom', message, path, input, params: { code } });
}

const slugSchema = z.string().regex(TEMPLATE_SLUG_RE, 'Use lowercase letters, digits and dashes');
const areaSchema = z.string().regex(AREA_RE, 'Use a lowercase name of letters, digits and dashes');

// Markers ------------------------------------------------------------------------------------------------

export const textMarkerSchema = z.strictObject({
  $t: z.string().regex(KEY_RE, 'A $t key is lowercase segments of a-z, 0-9, _ and -, joined by dots'),
  vars: z.record(z.string(), z.union([z.string(), z.number()])).optional(),
}) satisfies z.ZodType<TextMarker>;

/** A Marker field: a `$t` marker, or a string without letters (punctuation, numbers, symbols). */
export const markerSchema = z.union([
  z.string().refine((s) => !LETTER_RE.test(s), {
    message: 'Text with letters must be a $t marker',
    params: { code: 'marker_required' },
  }),
  textMarkerSchema,
]) satisfies z.ZodType<Marker>;

export const mediaMarkerSchema = z.strictObject({
  $media: z.custom<`art:${string}`>((v) => typeof v === 'string' && ART_RE.test(v), {
    message: '$media must be "art:<name>"',
    params: { code: 'invalid_marker' },
  }),
}) satisfies z.ZodType<MediaMarker>;

export const linkMarkerSchema = z.strictObject({
  $link: z.custom<`page:${string}`>((v) => typeof v === 'string' && PAGE_LINK_RE.test(v), {
    message: '$link must be "page:<key>"',
    params: { code: 'invalid_marker' },
  }),
}) satisfies z.ZodType<LinkMarker>;

export const dateMarkerSchema = z.strictObject({
  $date: z.strictObject({
    days: z.number().int(),
    time: z.string().regex(TIME_RE, 'time must be HH:MM'),
  }),
}) satisfies z.ZodType<DateMarker>;

const markerSchemas = {
  $t: textMarkerSchema, $media: mediaMarkerSchema, $link: linkMarkerSchema, $date: dateMarkerSchema,
} as const;

export function isTextMarker(v: unknown): v is TextMarker {
  return textMarkerSchema.safeParse(v).success;
}
export function isMediaMarker(v: unknown): v is MediaMarker {
  return mediaMarkerSchema.safeParse(v).success;
}
export function isLinkMarker(v: unknown): v is LinkMarker {
  return linkMarkerSchema.safeParse(v).success;
}
export function isDateMarker(v: unknown): v is DateMarker {
  return dateMarkerSchema.safeParse(v).success;
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** Checks every object inside an attribute value that has a key starting with '$': it must be exactly one
 * marker of 10.6. */
function checkMarkers(value: unknown, path: PropertyKey[], ctx: z.RefinementCtx): void {
  if (Array.isArray(value)) {
    value.forEach((item, i) => checkMarkers(item, [...path, i], ctx));
    return;
  }
  if (!isPlainObject(value)) return;
  const dollar = Object.keys(value).filter((k) => k.startsWith('$'));
  if (dollar.length === 0) {
    for (const [k, v] of Object.entries(value)) checkMarkers(v, [...path, k], ctx);
    return;
  }
  const kind = MARKER_KEYS.find((k) => k === dollar[0]);
  if (dollar.length > 1 || kind === undefined) {
    addIssue(ctx, 'invalid_marker', `Unknown marker ${dollar.join(', ')}: use one of ${MARKER_KEYS.join(', ')}`, path, value);
    return;
  }
  const result = markerSchemas[kind].safeParse(value);
  if (!result.success) {
    for (const issue of result.error.issues) {
      addIssue(ctx, 'invalid_marker', issue.message, [...path, ...issue.path], value);
    }
  }
}

// Blocks -------------------------------------------------------------------------------------------------

const attrsSchema = z
  .record(z.string(), z.unknown())
  .superRefine((attrs, ctx) => checkMarkers(attrs, [], ctx));

/** A Block without `id`: files hold no block ids (10.6). */
export const templateBlockSchema: z.ZodType<TemplateBlock> = z.lazy(() =>
  z.strictObject({
    type: z.string().regex(BLOCK_TYPE_RE, 'A block type is "<namespace>/<name>"'),
    v: z.number().int().min(1).optional(),
    attrs: attrsSchema.optional(),
    inner: z.array(templateBlockSchema).optional(),
    $fallback: z.array(templateBlockSchema).optional(),
  }),
);

/** Checks the document limits of 4.1 on a block tree. A `$fallback` stands where its block stands. */
function checkTree(blocks: readonly TemplateBlock[], ctx: z.RefinementCtx): void {
  let count = 0;
  const walk = (list: readonly TemplateBlock[], depth: number, path: PropertyKey[]): void => {
    list.forEach((block, i) => {
      count += 1;
      if (depth > LIMITS.depth) {
        addIssue(ctx, 'too_deep', `Blocks nest deeper than ${LIMITS.depth} levels`, [...path, i], block);
        return;
      }
      if (block.inner) walk(block.inner, depth + 1, [...path, i, 'inner']);
      if (block.$fallback) walk(block.$fallback, depth, [...path, i, '$fallback']);
    });
  };
  walk(blocks, 1, []);
  if (count > LIMITS.blocks) addIssue(ctx, 'too_many_blocks', `More than ${LIMITS.blocks} blocks`, [], blocks);
}

/** The top-level blocks of a file, with the tree limits checked. */
export const templateBlocksSchema = z.array(templateBlockSchema).superRefine((blocks, ctx) => checkTree(blocks, ctx));

const requiresPluginsSchema = z.strictObject({ plugins: z.array(slugSchema) });

// Files --------------------------------------------------------------------------------------------------

export const pageTemplateFileSchema = z.strictObject({
  format: z.literal('folio-page-template'),
  version: z.literal(1),
  slug: slugSchema,
  scope: z.enum(['page', 'post']),
  name: markerSchema,
  description: markerSchema,
  category: z.enum(PAGE_TEMPLATE_CATEGORIES),
  layout: slugSchema.optional(),
  requires: requiresPluginsSchema.optional(),
  blocks: templateBlocksSchema,
}) satisfies z.ZodType<PageTemplateFile>;

export const patternFileSchema = z.strictObject({
  format: z.literal('folio-pattern'),
  version: z.literal(1),
  slug: slugSchema,
  title: markerSchema,
  category: z.enum(PATTERN_CATEGORIES),
  keywords: z.array(z.string().min(1).max(64)).optional(),
  requires: requiresPluginsSchema.optional(),
  blocks: templateBlocksSchema,
}) satisfies z.ZodType<PatternFile>;

export const partFileSchema = z.strictObject({
  v: z.literal(1),
  blocks: templateBlocksSchema,
}) satisfies z.ZodType<PartFile>;

export const starterMenuItemSchema: z.ZodType<StarterMenuItem> = z.lazy(() => {
  const children = z.array(starterMenuItemSchema).optional();
  return z.union([
    z.strictObject({ page: slugSchema, children }),
    z.strictObject({ custom: z.string().min(1).max(2000), label: markerSchema, children }),
    z.strictObject({ home: z.literal(true), label: markerSchema.optional(), children }),
  ]);
});

/** A page template id a file may name: core, theme or plugin (user templates are rows, not files). */
const fileTemplateIdSchema = z.string().refine(
  (id) => {
    const parts = parseTemplateId(id);
    return parts !== null && (parts.source === 'core' || parts.source === 'theme' || parts.source === 'plugin');
  },
  {
    message: 'A page template id is "core:<slug>", "theme:<id>:<slug>" or "plugin:<id>:<slug>"',
    params: { code: 'invalid_template_id' },
  },
);

const starterPageSchema = z
  .strictObject({
    key: slugSchema,
    title: markerSchema,
    slug: markerSchema,
    template: fileTemplateIdSchema.optional(),
    blocks: templateBlocksSchema.optional(),
    layout: slugSchema.optional(),
    front: z.literal(true).optional(),
    postsPage: z.literal(true).optional(),
    privacy: z.literal(true).optional(),
    parent: slugSchema.optional(),
  })
  .refine((p) => (p.template === undefined) !== (p.blocks === undefined), {
    message: 'A page has a template or blocks, one of the two',
    path: ['template'],
    params: { code: 'template_or_blocks' },
  });

const starterPostSchema = z.strictObject({
  title: markerSchema,
  excerpt: markerSchema.optional(),
  category: markerSchema.optional(),
  tags: z.array(markerSchema).optional(),
  featuredMedia: mediaMarkerSchema.optional(),
  blocks: templateBlocksSchema,
  daysAgo: z.number().int().min(0),
});

const starterOptionsSchema = z.strictObject({
  posts_per_page: z.number().int().min(1).max(100).optional(),
  site_tagline: markerSchema.optional(),
  date_style: z.enum(['long', 'medium', 'short', 'iso']).optional(),
  comments_default_open: z.boolean().optional(),
});

interface KeyAt { key: string; path: PropertyKey[] }

/** Every `{"$link": "page:<key>"}` inside a value, with its path. */
function collectLinks(value: unknown, path: PropertyKey[], out: KeyAt[]): void {
  if (Array.isArray(value)) {
    value.forEach((item, i) => collectLinks(item, [...path, i], out));
  } else if (isPlainObject(value)) {
    const link = value['$link'];
    if (typeof link === 'string' && link.startsWith('page:')) out.push({ key: link.slice('page:'.length), path });
    else for (const [k, v] of Object.entries(value)) collectLinks(v, [...path, k], out);
  }
}

function collectMenuPages(items: readonly StarterMenuItem[], path: PropertyKey[], out: KeyAt[]): void {
  items.forEach((item, i) => {
    if ('page' in item) out.push({ key: item.page, path: [...path, i, 'page'] });
    if (item.children) collectMenuPages(item.children, [...path, i, 'children'], out);
  });
}

/** Rules across a starter's pages: unique keys, parents and links that name a page, one page per flag. */
function checkStarter(file: StarterFile, ctx: z.RefinementCtx): void {
  const keys = new Set<string>();
  file.pages.forEach((page, i) => {
    if (keys.has(page.key)) addIssue(ctx, 'duplicate_value', `Page key "${page.key}" is used twice`, ['pages', i, 'key'], page.key);
    keys.add(page.key);
  });
  file.pages.forEach((page, i) => {
    if (page.parent !== undefined && (page.parent === page.key || !keys.has(page.parent))) {
      addIssue(ctx, 'unknown_page', `Parent "${page.parent}" is not another page of this starter`, ['pages', i, 'parent'], page.parent);
    }
  });
  for (const flag of ['front', 'postsPage', 'privacy'] as const) {
    if (file.pages.filter((p) => p[flag] === true).length > 1) {
      addIssue(ctx, 'duplicate_value', `More than one page has ${flag}`, ['pages'], file.pages);
    }
  }
  const links: KeyAt[] = [];
  file.pages.forEach((page, i) => collectLinks(page.blocks, ['pages', i, 'blocks'], links));
  file.posts?.forEach((post, i) => collectLinks(post.blocks, ['posts', i, 'blocks'], links));
  for (const [area, blocks] of Object.entries(file.parts ?? {})) collectLinks(blocks, ['parts', area], links);
  for (const { key, path } of links) {
    if (key !== 'home' && !keys.has(key)) {
      addIssue(ctx, 'unknown_page', `$link names page "${key}", which this starter does not have`, path, key);
    }
  }
  const menuPages: KeyAt[] = [];
  for (const [location, items] of Object.entries(file.menus ?? {})) collectMenuPages(items, ['menus', location], menuPages);
  for (const { key, path } of menuPages) {
    if (!keys.has(key)) addIssue(ctx, 'unknown_page', `Menu item names page "${key}", which this starter does not have`, path, key);
  }
}

export const starterFileSchema = z
  .strictObject({
    format: z.literal('folio-starter'),
    version: z.literal(1),
    slug: slugSchema,
    name: markerSchema,
    description: markerSchema,
    theme: slugSchema,
    themeSettings: z.record(z.string(), z.unknown()).optional(),
    options: starterOptionsSchema.optional(),
    recommendedPlugins: z.array(slugSchema).optional(),
    screenshot: z.string().regex(/^[a-z0-9][a-z0-9-]*\.jpg$/, 'screenshot is a .jpg file in the starter folder'),
    pages: z.array(starterPageSchema).min(1),
    posts: z.array(starterPostSchema).optional(),
    menus: z.record(areaSchema, z.array(starterMenuItemSchema)).optional(),
    parts: z.record(areaSchema, templateBlocksSchema).optional(),
  })
  .superRefine((file, ctx) => checkStarter(file, ctx)) satisfies z.ZodType<StarterFile>;

// Export and import ----------------------------------------------------------------------------------------

const JPEG_DATA_URL = 'data:image/jpeg;base64,';

function base64Bytes(b64: string): number {
  const padding = b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0;
  return (b64.length / 4) * 3 - padding;
}

const thumbnailSchema = z.string().superRefine((s, ctx) => {
  const b64 = s.startsWith(JPEG_DATA_URL) ? s.slice(JPEG_DATA_URL.length) : '';
  if (b64.length === 0 || b64.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(b64)) {
    addIssue(ctx, 'invalid_thumbnail', 'A thumbnail is a data:image/jpeg;base64 URL', [], s);
  } else if (base64Bytes(b64) > TEMPLATE_LIMITS.thumbnailBytes) {
    addIssue(ctx, 'thumbnail_too_big', `A thumbnail is at most ${TEMPLATE_LIMITS.thumbnailBytes / 1024} KB`, [], s);
  }
});

export const templateFileEntrySchema = z.strictObject({
  uuid: z.string().regex(UUID_RE, 'uuid must be a UUID'),
  scope: z.enum(['page', 'post', 'pattern']),
  synced: z.boolean().optional(),
  name: z.string().min(1).max(200),
  description: z.string().max(2000),
  category: z.string().min(1).max(64),
  layout: slugSchema.optional(),
  lang: z.string().regex(LANGUAGE_CODE_RE, 'lang must be a language code').optional(),
  doc: folioDocSchema,                    // parseDocument: shapes, ids and the limits of 4.1
  thumbnail: thumbnailSchema.optional(),
  requires: z.strictObject({ blocks: z.array(z.string().regex(BLOCK_TYPE_RE)) }).optional(),
});

export const templateFileSchema = z.strictObject({
  format: z.literal('folio-template'),
  version: z.literal(1),
  folio: z.string().min(1).max(64),
  exportedAt: z.iso.datetime({ offset: true }),
  templates: z.array(templateFileEntrySchema).max(TEMPLATE_LIMITS.templatesPerFile),
}) satisfies z.ZodType<TemplateFile>;
