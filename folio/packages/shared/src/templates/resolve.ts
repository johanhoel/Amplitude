// The marker resolver (PLAN 10.6): turns the TemplateBlock tree of a template, pattern, part or starter file into
// blocks, in the language of the page.
//
// Where a `$t` marker stands decides what it gives: as the `text` of a text node, or as any other object property
// (an attribute such as `alt` or `label`), the translated string; as an element of an array (an Inline value such
// as `"text": [{"$t": "hero.title"}]`, a table cell, a list paragraph's content), one text node. The resolver has
// no block definitions, so an Inline attribute is written as an array in the files.

import type { Translate } from '../i18n/types.js';
import { newBlockId } from '../schema/ids.js';
import type { Block } from '../schema/index.js';
import { sha256HexSync } from '../util/hash.js';
import type { TemplateBlock } from './types.js';

export type ResolveMode = 'insert' | 'part-default';

export interface ResolveTemplateOptions {
  /** The target language: `$t` markers resolve in it, English as fallback. */
  lang: string;
  /** The domain of the file's strings: `templates` for core files, `theme.<id>` or `plugin.<id>` for theirs. */
  domain: string;
  /** `insert`: every block gets a new random id. `part-default`: ids are `b_` and the first 10 hex characters of
   * sha256(`<theme>/<area>/<path of the block in the tree>`), the same on every render (8.6.6 step 4). */
  mode: ResolveMode;
  /** t() for `domain` in `lang` (the server's translatorFor). */
  t: Translate;
  /** True when a block type is registered at insert time: a block whose type is not uses its `$fallback`. */
  isRegistered(type: string): boolean;
  /** Server callback for `{"$media": "art:<name>"}`: imports the art once (or finds it) and gives its media id. */
  media(name: string): Promise<number>;
  /** `{"$link": "page:<key>"}`: starters give the `folio:post/<group>` of that page. Without it, `home` gives
   * '/' and any other key '#'. */
  link?(key: string): string;
  /** The site timezone for `$date` markers. */
  timeZone: string;
  /** Insert or import time in ms; defaults to Date.now(). */
  now?: number;
  /** `part-default` mode: the theme and area whose default part this is. */
  part?: { theme: string; area: string };
}

interface Run {
  opts: ResolveTemplateOptions;
  now: number;
}

const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** True when every key of `v` is in `allowed` and `required` is one of them. */
function hasOnly(v: Record<string, unknown>, required: string, allowed: readonly string[]): boolean {
  const keys = Object.keys(v);
  return keys.includes(required) && keys.every((k) => allowed.includes(k));
}

function textVars(v: unknown): Record<string, string | number> | undefined {
  if (!isPlainObject(v)) return undefined;
  const out: Record<string, string | number> = {};
  for (const [k, x] of Object.entries(v)) if (typeof x === 'string' || typeof x === 'number') out[k] = x;
  return out;
}

/** The parts of a UTC instant as wall-clock time in `timeZone` ('UTC' when Intl does not know the zone). */
function wallClock(ms: number, timeZone: string): { y: number; m: number; d: number; h: number; mi: number; s: number } {
  let fmt: Intl.DateTimeFormat;
  try {
    fmt = new Intl.DateTimeFormat('en-US', {
      timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
    });
  } catch (_e) {
    fmt = new Intl.DateTimeFormat('en-US', {
      timeZone: 'UTC', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
    });
  }
  const parts = fmt.formatToParts(ms);
  const get = (type: Intl.DateTimeFormatPartTypes): number => Number(parts.find((p) => p.type === type)?.value ?? '0');
  return { y: get('year'), m: get('month'), d: get('day'), h: get('hour') % 24, mi: get('minute'), s: get('second') };
}

/** How far `timeZone` is ahead of UTC at the instant `ms`, in ms. */
function zoneOffset(ms: number, timeZone: string): number {
  const whole = Math.floor(ms / 1000) * 1000;
  const w = wallClock(whole, timeZone);
  return Date.UTC(w.y, w.m - 1, w.d, w.h, w.mi, w.s) - whole;
}

/** `{"$date": {days, time}}`: the time HH:MM in the site timezone, `days` calendar days after `now`, in ms. */
export function resolveDateMarker(days: number, time: string, timeZone: string, now: number): number {
  const m = TIME_RE.exec(time);
  const hh = m ? Number(m[1]) : 0;
  const mm = m ? Number(m[2]) : 0;
  const today = wallClock(now, timeZone);
  const wall = Date.UTC(today.y, today.m - 1, today.d + days, hh, mm);
  // The offset at the guess, then again at the result, so a date across a DST change still lands on HH:MM.
  const first = wall - zoneOffset(wall, timeZone);
  return wall - zoneOffset(first, timeZone);
}

/** Resolves the markers inside one attribute value. `inArray`: the value is an element of an array. */
async function resolveValue(v: unknown, run: Run, inArray: boolean): Promise<unknown> {
  if (Array.isArray(v)) {
    const out: unknown[] = [];
    for (const item of v) {
      const resolved = await resolveValue(item, run, true);
      // A `$t` that translates to '' leaves no text node: Inline text is never empty (4.2).
      if (isPlainObject(item) && typeof item['$t'] === 'string' && isPlainObject(resolved) && resolved['text'] === '') continue;
      out.push(resolved);
    }
    return out;
  }
  if (!isPlainObject(v)) return v;
  const { opts } = run;
  if (typeof v['$t'] === 'string' && hasOnly(v, '$t', ['$t', 'vars'])) {
    const text = opts.t(v['$t'], textVars(v['vars']));
    return inArray ? { type: 'text', text } : text;
  }
  if (typeof v['$media'] === 'string' && hasOnly(v, '$media', ['$media']) && v['$media'].startsWith('art:')) {
    return opts.media(v['$media'].slice('art:'.length));
  }
  if (typeof v['$link'] === 'string' && hasOnly(v, '$link', ['$link']) && v['$link'].startsWith('page:')) {
    const key = v['$link'].slice('page:'.length);
    if (opts.link) return opts.link(key);
    return key === 'home' ? '/' : '#';
  }
  const date = v['$date'];
  if (isPlainObject(date) && hasOnly(v, '$date', ['$date']) && typeof date['days'] === 'number' && typeof date['time'] === 'string') {
    return resolveDateMarker(Math.trunc(date['days']), date['time'], opts.timeZone, run.now);
  }
  const out: Record<string, unknown> = {};
  for (const [k, x] of Object.entries(v)) out[k] = await resolveValue(x, run, false);
  return out;
}

function blockId(path: string, run: Run): string {
  const { opts } = run;
  if (opts.mode === 'insert') return newBlockId();
  const part = opts.part;
  if (!part) throw new Error('resolveTemplate: part-default mode needs opts.part');
  return `b_${sha256HexSync(`${part.theme}/${part.area}/${path}`).slice(0, 10)}`;
}

/** Resolves a list of blocks. `prefix` is the tree path of the list's parent ('' at the top). */
async function resolveList(list: readonly TemplateBlock[], prefix: string, run: Run): Promise<Block[]> {
  const out: Block[] = [];
  for (let i = 0; i < list.length; i++) {
    const tb = list[i];
    if (tb === undefined) continue;
    const path = prefix === '' ? String(i) : `${prefix}.${i}`;
    out.push(...(await resolveBlock(tb, path, run)));
  }
  return out;
}

/** One block, or the blocks of its `$fallback` when its type is not registered ([] drops it). */
async function resolveBlock(tb: TemplateBlock, path: string, run: Run): Promise<Block[]> {
  if (!run.opts.isRegistered(tb.type) && tb.$fallback !== undefined) {
    const fallback: Block[] = [];
    for (let k = 0; k < tb.$fallback.length; k++) {
      const fb = tb.$fallback[k];
      if (fb !== undefined) fallback.push(...(await resolveBlock(fb, `${path}.f${k}`, run)));
    }
    return fallback;
  }
  const attrs = (await resolveValue(tb.attrs ?? {}, run, false)) as Record<string, unknown>;
  const block: Block = { id: blockId(path, run), type: tb.type, attrs };
  if (tb.v !== undefined) block.v = tb.v;
  if (tb.inner !== undefined) block.inner = await resolveList(tb.inner, path, run);
  return [block];
}

/**
 * Resolves the markers of 10.6 and gives blocks with ids: `$t` text, `$media` ids, `$link` hrefs, `$date` times,
 * and `$fallback` in place of a block whose type is not registered (an empty `$fallback` drops it). A block of an
 * unregistered type without `$fallback` stays as it is, so the editor keeps it as an unknown block.
 */
export async function resolveTemplate(blocks: readonly TemplateBlock[], opts: ResolveTemplateOptions): Promise<Block[]> {
  if (opts.mode === 'part-default' && !opts.part) throw new Error('resolveTemplate: part-default mode needs opts.part');
  return resolveList(blocks, '', { opts, now: opts.now ?? Date.now() });
}
