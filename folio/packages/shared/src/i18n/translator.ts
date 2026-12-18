// createTranslator (PLAN 11.1).
//
// Lookup, for each domain of the chain in turn: the override for the language (`string_translations`), the
// shipped language, then the same two for the base language ('pt-br' to 'pt'), then for English. When no domain
// has the key, t() returns the key itself and reports it once.

import { baseLanguage } from '../lang/codes.js';
import { interpolate } from './interpolate.js';
import { LITERAL_PREFIX, SOURCE_LANGUAGE } from './keys.js';
import { isMessage, pickPlural } from './plural.js';
import type { Catalog, DomainCatalogs, Message, Translate, TranslatorOptions } from './types.js';

/** The languages a lookup tries, in order: the language, its base language, English. */
export function fallbackLanguages(lang: string): string[] {
  const chain = [lang];
  const base = baseLanguage(lang);
  if (base !== null && base !== lang) chain.push(base);
  if (!chain.includes(SOURCE_LANGUAGE)) chain.push(SOURCE_LANGUAGE);
  return chain;
}

/** The catalogs of one domain that a lookup in `lang` reads, first one first. */
function layersOf(domain: DomainCatalogs, lang: string): Catalog[] {
  const layers: Catalog[] = [];
  for (const l of fallbackLanguages(lang)) {
    const override = domain.overrides?.[l];
    if (override) layers.push(override);
    const shipped = domain.shipped[l];
    if (shipped) layers.push(shipped);
  }
  return layers;
}

function lookup(catalog: Catalog, key: string): Message | undefined {
  if (!Object.hasOwn(catalog, key)) return undefined;
  const value: unknown = catalog[key];
  return isMessage(value) ? value : undefined;
}

/**
 * One domain's catalog for `lang` with the fallbacks applied: every key any of its layers has, each from the
 * first layer that has a usable value. This is what the bundle route serves per domain.
 */
export function resolveCatalog(domain: DomainCatalogs, lang: string): Catalog {
  const out = Object.create(null) as Record<string, Message>;
  for (const layer of layersOf(domain, lang).reverse()) {
    for (const [key, value] of Object.entries(layer)) {
      if (isMessage(value)) out[key] = value;
    }
  }
  return out;
}

type MissingHandler = NonNullable<TranslatorOptions['onMissing']>;

const reported = new WeakMap<MissingHandler, Set<string>>();

function warnMissing(key: string, lang: string): void {
  console.warn(`i18n: no text for key "${key}" (language ${lang})`);
}

function report(handler: MissingHandler, key: string, lang: string): void {
  let keys = reported.get(handler);
  if (!keys) {
    keys = new Set();
    reported.set(handler, keys);
  }
  if (keys.has(key)) return;
  keys.add(key);
  handler(key, lang);
}

/**
 * Returns `t(key, vars?)` for one language.
 *
 * - A plural message (an object) picks its text with `Intl.PluralRules(locale).select(vars.count)`, falling
 *   back to `other`.
 * - `{name}` takes `vars.name`; numbers are formatted with `Intl.NumberFormat(locale)`.
 * - A key that starts with '=' is literal text and comes back without the '=' (9.5).
 * - A key no catalog has comes back as it is, and `onMissing` hears of it once per key.
 */
export function createTranslator(opts: TranslatorOptions): Translate {
  const { lang, locale } = opts;
  const domains: readonly DomainCatalogs[] = 'shipped' in opts.catalogs ? [opts.catalogs] : opts.catalogs;
  const layers = domains.flatMap((d) => layersOf(d, lang));
  const onMissing = opts.onMissing ?? warnMissing;

  return (key, vars) => {
    if (key.startsWith(LITERAL_PREFIX)) return key.slice(LITERAL_PREFIX.length);
    for (const layer of layers) {
      const message = lookup(layer, key);
      if (message === undefined) continue;
      const text = typeof message === 'string' ? message : pickPlural(message, locale, vars?.['count']);
      return interpolate(text, vars, locale);
    }
    report(onMissing, key, lang);
    return key;
  };
}
