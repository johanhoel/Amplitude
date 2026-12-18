// The translation bundle of `GET /api/v1/i18n/bundle?lang=&domains=` (PLAN 11.1, 7.4): each asked domain's catalog
// for one language with the fallbacks applied (override, shipped, base language, English), an ETag over the body,
// and a small cache keyed by the catalog generation, so a saved translation shows on the next load.
import { createHash } from 'node:crypto';
import { resolveCatalog, type Catalog, type I18nBundle } from '@folio/shared/i18n';
import type { I18n } from './catalogs.js';

/** What the admin asks for when `domains` is left out. */
export const DEFAULT_BUNDLE_DOMAINS: readonly string[] = ['admin'];
/** At most this many domains in one request. */
export const MAX_BUNDLE_DOMAINS = 50;
/** Bundles kept per catalog generation; the oldest goes first. */
const MAX_CACHED = 100;

export interface BuiltBundle {
  bundle: I18nBundle;
  /** The JSON body as sent. */
  body: string;
  /** A strong ETag, quoted: sha256 of the body. */
  etag: string;
}

/** Each domain's catalog for `lang` with the fallbacks of 11.1; a domain with no text gives an empty catalog. */
export function buildBundle(i18n: I18n, lang: string, domains: readonly string[]): I18nBundle {
  const catalogs: Record<string, Catalog> = {};
  for (const domain of domains) {
    const source = i18n.catalogsOf(domain);
    catalogs[domain] = source ? resolveCatalog(source, lang) : {};
  }
  return { lang, catalogs };
}

const cache = new Map<string, BuiltBundle>();
let cacheGeneration = -1;

/** The bundle, its body and its ETag, from the cache when the catalogs have not changed since it was built. */
export function bundleFor(i18n: I18n, lang: string, domains: readonly string[]): BuiltBundle {
  if (cacheGeneration !== i18n.generation) {
    cache.clear();
    cacheGeneration = i18n.generation;
  }
  const id = `${lang}|${domains.join(',')}`;
  const hit = cache.get(id);
  if (hit) {
    cache.delete(id);
    cache.set(id, hit);
    return hit;
  }
  const bundle = buildBundle(i18n, lang, domains);
  const body = JSON.stringify(bundle);
  const built: BuiltBundle = { bundle, body, etag: `"${createHash('sha256').update(body).digest('base64url')}"` };
  cache.set(id, built);
  if (cache.size > MAX_CACHED) {
    const oldest = cache.keys().next();
    if (!oldest.done) cache.delete(oldest.value);
  }
  return built;
}

/** True when an If-None-Match header names this ETag (weak comparison, as RFC 9110 asks for If-None-Match). */
export function etagMatches(ifNoneMatch: string | undefined, etag: string): boolean {
  if (!ifNoneMatch) return false;
  const bare = etag.replace(/^W\//, '');
  return ifNoneMatch.split(',').some((part) => {
    const tag = part.trim();
    return tag === '*' || tag.replace(/^W\//, '') === bare;
  });
}
