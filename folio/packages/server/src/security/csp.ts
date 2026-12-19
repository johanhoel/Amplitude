// Content Security Policy (PLAN 14.6, D22): 'self' plus sha256 hashes of inline scripts, no nonces. Plugins add
// hosts per directive through the `csp.directives` filter; values must be https hosts or sha256 hashes, so a
// plugin cannot add 'unsafe-eval' or '*'.
import type { RequestArea } from '@folio/shared/hooks';
import { EMBED_FRAME_ORIGINS } from '@folio/shared/util';
import { applyFilters } from '../runtime/hooks.js';

export type CspArea = 'site' | 'preview' | 'admin' | 'install';

export interface CspContext {
  /** `'sha256-...'` values for inline scripts on the page (4.8, 9.9). */
  scriptHashes?: readonly string[];
  /** Directive additions, already through `csp.directives` (see cspAdditions). */
  directives?: Readonly<Record<string, readonly string[]>>;
}

/** What a `csp.directives` value must look like (14.6). */
export const CSP_VALUE_RE = /^(https:\/\/[a-z0-9.-]+(:\d+)?(\/[\w./-]*)?|'sha256-[A-Za-z0-9+/=]+')$/;

/**
 * The frame hosts of the embed and map providers (4.5, 14.6): the origins every frame `src` that parseEmbedUrl
 * builds starts with, so the CSP, the placeholder render and `/_folio/embed.js` share one list. A frame loads only
 * after a click on its placeholder (D63).
 */
export const EMBED_FRAME_HOSTS: readonly string[] = EMBED_FRAME_ORIGINS;

type Directives = Record<string, string[]>;

function siteDirectives(): Directives {
  return {
    'default-src': ["'self'"],
    'script-src': ["'self'"],
    'style-src-elem': ["'self'"],
    'style-src-attr': ["'unsafe-inline'"],
    // Images come from the site itself (4.5); a plugin that shows images from another host adds that host.
    'img-src': ["'self'", 'data:'],
    'font-src': ["'self'"],
    'media-src': ["'self'"],
    'connect-src': ["'self'"],
    'frame-src': [...EMBED_FRAME_HOSTS],
    'object-src': ["'none'"],
    'base-uri': ["'self'"],
    'form-action': ["'self'"],
    'frame-ancestors': ["'self'"],
  };
}

function adminDirectives(): Directives {
  return {
    'default-src': ["'self'"],
    'script-src': ["'self'"],
    'style-src': ["'self'", "'unsafe-inline'"],
    'img-src': ["'self'", 'data:', 'blob:'],
    'media-src': ["'self'", 'blob:'],
    'connect-src': ["'self'"],
    'frame-src': ["'self'", ...EMBED_FRAME_HOSTS],
    'object-src': ["'none'"],
    'base-uri': ["'self'"],
    'form-action': ["'self'"],
    'frame-ancestors': ["'none'"],
  };
}

/** The install wizard: no scripts at all, its own stylesheet (13.2). */
function installDirectives(): Directives {
  return {
    'default-src': ["'self'"],
    'script-src': ["'none'"],
    'style-src': ["'self'"],
    'img-src': ["'self'", 'data:'],
    'connect-src': ["'self'"],
    'object-src': ["'none'"],
    'base-uri': ["'self'"],
    'form-action': ["'self'"],
    'frame-ancestors': ["'none'"],
  };
}

function baseFor(area: CspArea): Directives {
  switch (area) {
    case 'admin':
      return adminDirectives();
    case 'install':
      return installDirectives();
    case 'site':
    case 'preview':
      return siteDirectives();
  }
}

/** Keeps the additions that pass CSP_VALUE_RE, for directives that exist; never touches 'none' lists. */
function merge(base: Directives, additions: Readonly<Record<string, readonly string[]>>): void {
  for (const [name, values] of Object.entries(additions)) {
    const list = base[name];
    if (!list || list.includes("'none'")) continue;
    for (const value of values) if (CSP_VALUE_RE.test(value) && !list.includes(value)) list.push(value);
  }
}

/** The policy for an area (3.5). Script hashes go into script-src; additions are validated here. */
export function buildCsp(area: CspArea, ctx: CspContext = {}): string {
  const directives = baseFor(area);
  if (ctx.directives) merge(directives, ctx.directives);
  const hashes = (ctx.scriptHashes ?? []).filter((h) => CSP_VALUE_RE.test(h) && h.startsWith("'sha256-"));
  const scripts = directives['script-src'];
  if (scripts && !scripts.includes("'none'")) for (const h of hashes) if (!scripts.includes(h)) scripts.push(h);
  return Object.entries(directives)
    .map(([name, values]) => `${name} ${values.join(' ')}`)
    .join('; ');
}

/** Runs `csp.directives` for an area; the result goes to buildCsp as `ctx.directives`. */
export async function cspAdditions(area: CspArea): Promise<Record<string, string[]>> {
  const filterArea: RequestArea = area;
  return applyFilters('csp.directives', {}, { area: filterArea });
}
