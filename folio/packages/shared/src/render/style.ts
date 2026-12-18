// Style attributes to classes and custom properties (PLAN 4.3, 4.8 rule 3). Values are enum members, integers
// and regex-checked colours only; anything else is dropped, so no free CSS reaches a page.
import type { BlockDef } from '../registry/types.js';
import {
  ANCHOR_RE,
  FONT_SIZE_SLUG_RE,
  HEX_COLOR_RE,
  PALETTE_SLUG_RE,
  SPACE_REFS,
  isClassList,
  type ColorRef,
  type SpaceRef,
  type StyleAttrs,
} from '../schema/style.js';
import { attrs, classes, type SafeHtml } from './html.js';

const PROPERTY = /^(--fo-[a-z0-9-]+|[a-z][a-z-]*)$/;
const VALUE_CHARS = /^[a-zA-Z0-9 .,%#()/*+_-]*$/;
const FUNCTIONS = /([a-zA-Z-]+)\s*\(/g;
const ALLOWED_FUNCTIONS = new Set(['var', 'calc', 'min', 'max', 'clamp']);

/** True when a value may go into a style attribute: plain tokens, numbers, hex colours and var/calc/min/max/clamp. */
export function isSafeCssValue(value: string): boolean {
  if (value.length > 200 || !VALUE_CHARS.test(value)) return false;
  for (const m of value.matchAll(FUNCTIONS)) {
    if (!ALLOWED_FUNCTIONS.has((m[1] ?? '').toLowerCase())) return false;
  }
  return true;
}

/**
 * A style attribute value from properties: `--fo-cols:2fr 1fr;--fo-gap:var(--fo-space-l)`. Numbers are written as
 * is; null and undefined are skipped; a property or value that fails the checks above is dropped.
 */
export function styleVars(vars: Record<string, string | number | null | undefined>): string {
  const out: string[] = [];
  for (const [prop, raw] of Object.entries(vars)) {
    if (raw === null || raw === undefined || !PROPERTY.test(prop)) continue;
    if (typeof raw === 'number' && !Number.isFinite(raw)) continue;
    const value = String(raw);
    if (!isSafeCssValue(value)) continue;
    out.push(`${prop}:${value}`);
  }
  return out.join(';');
}

/** The root class of a block (PLAN 4.5): `fo-<name>` for core blocks, `fo-<plugin>-<name>` for plugin blocks. */
export function blockClass(type: string): string {
  const [ns, name] = type.split('/');
  return ns === 'core' ? `fo-${name ?? ''}` : `fo-${ns ?? ''}-${name ?? ''}`;
}

/** A ColorRef as a CSS value: `var(--fo-color-<slug>)` or the hex colour. Null when it fails both checks. */
export function colorValue(ref: ColorRef | undefined): string | null {
  if (ref === undefined) return null;
  if (HEX_COLOR_RE.test(ref)) return ref;
  if (PALETTE_SLUG_RE.test(ref)) return `var(--fo-color-${ref})`;
  return null;
}

/** A SpaceRef as a CSS value: '0' or `var(--fo-space-<ref>)`. Null for anything else. */
export function spaceValue(ref: SpaceRef | undefined): string | null {
  if (ref === undefined || !(SPACE_REFS as readonly string[]).includes(ref)) return null;
  return ref === '0' ? '0' : `var(--fo-space-${ref})`;
}

/**
 * The root attributes of a block: ` class="..." id="..." style="..."`, each with a leading space. Classes:
 * `fo-<name>`, `fo-w-<width>`, `fo-ta-<align>`, `fo-fs-<slug>`, `fo-hide-<device>`, `fo-has-text`, `fo-has-bg`,
 * `fo-has-padding`, `fo-has-margin`, then `extra.class`, then the user's className. Custom properties: `--fo-text`,
 * `--fo-bg`, `--fo-pt`, `--fo-pr`, `--fo-pb`, `--fo-pl`, `--fo-mt`, `--fo-mb`, then `extra.style`. Only the
 * attributes the definition supports are read.
 */
export function blockAttrs(
  def: Pick<BlockDef, 'type' | 'supports'>,
  a: StyleAttrs,
  extra?: { class?: string[]; style?: Record<string, string> },
): SafeHtml {
  const s = def.supports ?? {};
  const cls: Array<string | false | undefined> = [blockClass(def.type)];
  const vars: Record<string, string | null> = {};

  if (s.width && a.width && ['content', 'wide', 'full'].includes(a.width)) cls.push(`fo-w-${a.width}`);
  if (s.textAlign && a.textAlign && ['start', 'center', 'end'].includes(a.textAlign)) cls.push(`fo-ta-${a.textAlign}`);
  if (s.fontSize && a.fontSize && FONT_SIZE_SLUG_RE.test(a.fontSize)) cls.push(`fo-fs-${a.fontSize}`);
  if (s.hideOn && Array.isArray(a.hideOn)) {
    for (const d of ['mobile', 'tablet', 'desktop'] as const) if (a.hideOn.includes(d)) cls.push(`fo-hide-${d}`);
  }
  if (s.color && a.color) {
    const text = colorValue(a.color.text);
    const bg = colorValue(a.color.background);
    if (text !== null) {
      cls.push('fo-has-text');
      vars['--fo-text'] = text;
    }
    if (bg !== null) {
      cls.push('fo-has-bg');
      vars['--fo-bg'] = bg;
    }
  }
  if (s.spacing && a.spacing) {
    const p = a.spacing.padding;
    if (Array.isArray(p) && p.length === 4) {
      const [pt, pr, pb, pl] = p.map((r) => spaceValue(r));
      if (pt != null && pr != null && pb != null && pl != null) {
        cls.push('fo-has-padding');
        Object.assign(vars, { '--fo-pt': pt, '--fo-pr': pr, '--fo-pb': pb, '--fo-pl': pl });
      }
    }
    const m = a.spacing.margin;
    if (Array.isArray(m) && m.length === 2) {
      const [mt, mb] = m.map((r) => spaceValue(r));
      if (mt != null && mb != null) {
        cls.push('fo-has-margin');
        Object.assign(vars, { '--fo-mt': mt, '--fo-mb': mb });
      }
    }
  }
  for (const c of extra?.class ?? []) cls.push(c);
  if (s.className && a.className && isClassList(a.className)) cls.push(a.className);

  const style = styleVars({ ...vars, ...(extra?.style ?? {}) });
  const anchor = s.anchor && a.anchor && ANCHOR_RE.test(a.anchor) ? a.anchor : null;
  return attrs({ class: classes(...cls), id: anchor, style: style === '' ? null : style });
}
