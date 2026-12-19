// Template parts (PLAN 8.6.6): the header, footer, sidebar and other areas of the active theme. A part is the
// published `part` post of the theme and area in the page language, else in the default language, else the
// parent theme's, else the theme's own `parts/<area>.json` resolved in `part-default` mode (10.6). A column of a
// part whose blocks all render nothing (a menu location with no menu) is left out, so it takes no room.
import { readFileSync } from 'node:fs';
import type { Database } from 'better-sqlite3';
import { EMPTY, html, renderDocument, type RenderContext, type RenderHooks, type SafeHtml } from '@folio/shared/render';
import type { BlockRegistry } from '@folio/shared/registry';
import type { Block } from '@folio/shared/schema';
import { partFileSchema, resolveTemplate } from '@folio/shared/templates';
import { parseDoc } from '../content/rows.js';
import { getOption } from '../db/options.js';
import { translatorFor } from '../i18n/catalogs.js';
import type { Logger } from '../log.js';
import { applyFilters } from '../runtime/hooks.js';
import { themeFile, themeIdOfDir, themesGeneration, type MergedTheme, type ThemeLayout } from './loader.js';

const AREA_RE = /^[a-z][a-z0-9_-]{0,31}$/;
const defaults = new Map<string, { generation: number; blocks: Block[] }>();

/** The blocks of a published `part` post `<theme>/<area>` in a language, or null. */
function partRow(db: Database, themeId: string, area: string, lang: string): Block[] | null {
  const row = db
    .prepare("SELECT doc FROM posts WHERE type = 'part' AND slug = ? AND lang = ? AND status = 'published' ORDER BY id LIMIT 1")
    .get(`${themeId}/${area}`, lang) as { doc: string } | undefined;
  return row ? parseDoc(row.doc).blocks : null;
}

/** The id of live media imported from a piece of art (media.meta.core.art, 10.6), or 0 when none is left. */
function artMediaId(db: Database, name: string): number {
  try {
    const row = db
      .prepare("SELECT id FROM media WHERE json_extract(meta, '$.core.art') = ? AND file NOT LIKE '.trash/%' ORDER BY id LIMIT 1")
      .get(name) as { id: number } | undefined;
    return row?.id ?? 0;
  } catch (_e) {
    return 0;
  }
}

/** The theme's own `parts/<area>.json` (child, then parent), resolved in the page language; [] when missing. */
async function defaultPart(
  db: Database,
  theme: MergedTheme,
  area: string,
  lang: string,
  registry: BlockRegistry,
  log: Logger | null,
): Promise<Block[]> {
  const key = `${theme.id}\u0000${theme.dirs.join('\u0000')}\u0000${area}\u0000${lang}`;
  const hit = defaults.get(key);
  if (hit && hit.generation === themesGeneration()) return hit.blocks;
  const path = themeFile(theme, `parts/${area}.json`);
  let blocks: Block[] = [];
  if (path) {
    try {
      const file = partFileSchema.parse(JSON.parse(readFileSync(path, 'utf8')));
      const domain = `theme.${themeIdOfDir(theme, path)}`;
      blocks = await resolveTemplate(file.blocks, {
        lang,
        domain,
        mode: 'part-default',
        t: translatorFor(domain, lang),
        isRegistered: (type) => registry.get(type) !== undefined,
        media: (name) => Promise.resolve(artMediaId(db, name)),
        timeZone: getOption<string>(db, 'timezone', 'UTC') || 'UTC',
        part: { theme: theme.id, area },
      });
    } catch (e) {
      log?.warn('theme part file not usable', { theme: theme.id, area, error: e instanceof Error ? e.message : String(e) });
      blocks = [];
    }
  }
  defaults.set(key, { generation: themesGeneration(), blocks });
  return blocks;
}

/** The blocks of an area before the `part.blocks` filter, by the lookup order of 8.6.6. */
export async function partBlocks(
  db: Database,
  theme: MergedTheme,
  area: string,
  lang: string,
  defaultLang: string,
  registry: BlockRegistry,
  log: Logger | null = null,
): Promise<Block[]> {
  const ids = theme.parent !== undefined ? [theme.id, theme.parent] : [theme.id];
  for (const id of ids) {
    const found = partRow(db, id, area, lang) ?? (lang !== defaultLang ? partRow(db, id, area, defaultLang) : null);
    if (found) return found;
  }
  return defaultPart(db, theme, area, lang, registry, log);
}

/** The areas a layout shows: those the theme defines and the layout turns on (8.6.5, 8.6.6). */
export function shownAreas(theme: MergedTheme, layout: ThemeLayout): string[] {
  return Object.keys(theme.areas).filter((area) => AREA_RE.test(area) && layout.parts[area] === true);
}

function tagOf(theme: MergedTheme, area: string): 'header' | 'footer' | 'aside' | 'div' {
  const tag = theme.areas[area]?.tag;
  if (tag) return tag;
  if (area === 'header' || area === 'footer') return area;
  return area === 'sidebar' ? 'aside' : 'div';
}

const COLUMNS = 'core/columns';
const COLUMN = 'core/column';
const GROUP = 'core/group';
/** The style attributes `core/columns` and `core/group` both support (4.5). */
const SHARED_STYLE = ['color', 'spacing', 'width', 'anchor', 'className', 'hideOn'] as const;

/** True when the blocks render to nothing but white space. Renders a copy of the context, so nothing it collects stays. */
async function rendersNothing(blocks: Block[], ctx: RenderContext, hooks: RenderHooks): Promise<boolean> {
  const probe: RenderContext = {
    ...ctx,
    depth: 0,
    seenPatterns: new Set(ctx.seenPatterns),
    scriptHashes: new Set(),
    assets: new Set(),
    head: [],
    cache: {},
  };
  // Errors are reported when the part renders for real; content.blocks is for whole documents.
  const quiet: RenderHooks = {};
  if (hooks.block) quiet.block = hooks.block;
  if (hooks.timeoutMs !== undefined) quiet.timeoutMs = hooks.timeoutMs;
  return String(await renderDocument(blocks, probe, quiet)).trim() === '';
}

/**
 * The blocks with every `core/column` left out whose blocks all render nothing: a footer column with a menu
 * location that has no menu yet, or a language switcher on a site with one language (8.6.6). Its ratio goes with
 * it, so the other columns share the row. When one column is left, it renders in a `core/group` with the style of
 * the columns block, across the full width. A column with no blocks at all is a spacer someone made, and stays.
 */
export async function dropEmptyColumns(blocks: Block[], ctx: RenderContext, hooks: RenderHooks): Promise<Block[]> {
  const out: Block[] = [];
  for (const block of blocks) {
    if (block.inner === undefined || block.inner.length === 0) {
      out.push(block);
      continue;
    }
    const inner = await dropEmptyColumns(block.inner, ctx, hooks);
    if (block.type !== COLUMNS) {
      out.push({ ...block, inner });
      continue;
    }
    const ratios: unknown[] = Array.isArray(block.attrs['ratios']) ? block.attrs['ratios'] : [];
    const kept: Block[] = [];
    const keptRatios: unknown[] = [];
    for (const [i, column] of inner.entries()) {
      const blocksOf = column.inner ?? [];
      if (column.type === COLUMN && blocksOf.length > 0 && (await rendersNothing(blocksOf, ctx, hooks))) continue;
      kept.push(column);
      keptRatios.push(ratios[i] ?? 1);
    }
    if (kept.length === inner.length) {
      out.push({ ...block, inner });
    } else if (kept.length >= 2) {
      out.push({ ...block, attrs: { ...block.attrs, ratios: keptRatios }, inner: kept });
    } else if (kept.length === 1) {
      const attrs: Record<string, unknown> = {};
      for (const name of SHARED_STYLE) if (block.attrs[name] !== undefined) attrs[name] = block.attrs[name];
      if (block.attrs['gap'] !== undefined) attrs['gap'] = block.attrs['gap'];
      out.push({ id: block.id, type: GROUP, attrs, inner: kept });
    }
  }
  return out;
}

export interface RenderPartsOptions {
  db: Database;
  theme: MergedTheme;
  layout: ThemeLayout;
  lang: string;
  defaultLang: string;
  registry: BlockRegistry;
  /** The page's context; each part renders with a copy whose post is null and whose root is the part. */
  ctx: RenderContext;
  hooks: RenderHooks;
  log?: Logger | null;
}

/** Every area the layout shows, rendered and wrapped (8.6.6), by area name. */
export async function renderParts(o: RenderPartsOptions): Promise<Record<string, SafeHtml>> {
  const out: Record<string, SafeHtml> = {};
  for (const area of shownAreas(o.theme, o.layout)) {
    const raw = await partBlocks(o.db, o.theme, area, o.lang, o.defaultLang, o.registry, o.log ?? null);
    const filtered: unknown = await applyFilters('part.blocks', raw, { area, lang: o.lang, theme: o.theme.id });
    const filteredBlocks = Array.isArray(filtered) ? (filtered as Block[]) : raw;
    const base: RenderContext = { ...o.ctx, post: null, root: filteredBlocks, depth: 0, seenPatterns: new Set(), firstImageDone: true };
    const blocks = await dropEmptyColumns(filteredBlocks, base, o.hooks);
    const ctx: RenderContext = { ...base, root: blocks };
    const body = blocks.length > 0 ? await renderDocument(blocks, ctx, o.hooks) : EMPTY;
    const tag = tagOf(o.theme, area);
    out[area] = html`<${tag} class="fo-content fo-part fo-part-${area}">${body}</${tag}>`;
  }
  return out;
}
