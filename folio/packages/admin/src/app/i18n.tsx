// Admin translations (PLAN 11.1, 12.13, 13.1). The admin loads GET /api/v1/i18n/bundle for the user's admin
// language before the first render; the English catalogs of locales/admin/**/en.json are bundled in as the text
// shown when the bundle cannot load, and as the last fallback for a key the bundle lacks.
// useT() keeps its name: every screen calls it.
import {
  createTranslator,
  formatDate as formatDateIn,
  formatNumber as formatNumberIn,
  formatTime as formatTimeIn,
  type Catalog,
  type DateStyle,
  type I18nBundle,
  type Message,
  type TimeStyle,
  type Translate,
} from '@folio/shared/i18n';
import { languageDir, localeFor } from '@folio/shared/lang';
import { createContext, useContext, type ReactNode } from 'react';
import { api } from './api';

export type { Translate } from '@folio/shared/i18n';

/** The admin's language, t() and the date and number formats of that language. */
export interface AdminI18n {
  /** Catalog language code: 'sv', 'pt-br'. */
  lang: string;
  /** Intl locale: 'sv-SE'. */
  locale: string;
  dir: 'ltr' | 'rtl';
  /** IANA zone for dates; the browser's zone until the session carries the site timezone. */
  timeZone: string;
  t: Translate;
  formatDate(ms: number, style?: DateStyle): string;
  formatTime(ms: number, style?: TimeStyle): string;
  formatNumber(n: number, opts?: Intl.NumberFormatOptions): string;
}

const englishFiles = import.meta.glob<Record<string, Message>>('../../../../locales/admin/**/en.json', {
  eager: true,
  import: 'default',
});

/** Every bundled locales/admin/<area>/en.json merged into one catalog. */
export const ENGLISH_CATALOG: Catalog = Object.assign({}, ...Object.values(englishFiles)) as Catalog;

function browserTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

/**
 * The AdminI18n for one language. `catalog` is the bundle's `admin` catalog (fallbacks already applied by the
 * server); the bundled English catalog stays behind it for keys it lacks.
 */
export function createAdminI18n(opts: { lang: string; catalog?: Catalog; timeZone?: string; english?: Catalog }): AdminI18n {
  const { lang } = opts;
  const english = opts.english ?? ENGLISH_CATALOG;
  const locale = localeFor(lang);
  const timeZone = opts.timeZone ?? browserTimeZone();
  const t = createTranslator({
    catalogs: { shipped: { en: english }, overrides: opts.catalog ? { [lang]: opts.catalog } : {} },
    lang,
    locale,
  });
  return {
    lang,
    locale,
    dir: languageDir(lang),
    timeZone,
    t,
    formatDate: (ms, style = 'long') => formatDateIn(ms, style, { locale, timeZone }),
    formatTime: (ms, style = 'short') => formatTimeIn(ms, style, { locale, timeZone }),
    formatNumber: (n, options = {}) => formatNumberIn(n, { locale, ...options }),
  };
}

/** English from the bundled catalogs only: tests, and the fallback when the bundle fails. */
export function englishI18n(catalog: Catalog = ENGLISH_CATALOG): AdminI18n {
  return createAdminI18n({ lang: 'en', english: catalog });
}

/** English t() over a catalog; a missing key comes back as itself. */
export function createEnglishTranslate(catalog: Catalog = ENGLISH_CATALOG): Translate {
  return englishI18n(catalog).t;
}

/** The admin catalog of GET /api/v1/i18n/bundle?lang=<lang>&domains=admin. */
export async function fetchAdminCatalog(lang: string, signal?: AbortSignal): Promise<Catalog> {
  const bundle = await api.get<I18nBundle>('/i18n/bundle', { query: { lang, domains: 'admin' }, signal });
  const catalog = bundle.catalogs['admin'];
  if (!catalog) throw new Error(`the i18n bundle for ${lang} has no admin catalog`);
  return catalog;
}

/**
 * The AdminI18n for `lang`, loaded from the bundle route. When the bundle cannot load, the admin shows English
 * from its bundled catalogs (11.1) rather than no text at all.
 */
export async function loadAdminI18n(lang: string, signal?: AbortSignal): Promise<AdminI18n> {
  try {
    return createAdminI18n({ lang, catalog: await fetchAdminCatalog(lang, signal) });
  } catch (error) {
    if (signal?.aborted) throw error;
    return englishI18n();
  }
}

const I18nContext = createContext<AdminI18n>(englishI18n());

export function I18nProvider({ value, children }: { value: AdminI18n; children: ReactNode }) {
  return <I18nContext value={value}>{children}</I18nContext>;
}

/** The current admin language with its t() and formats. */
export function useI18n(): AdminI18n {
  return useContext(I18nContext);
}

/** The t() of the current admin language. */
export function useT(): Translate {
  return useContext(I18nContext).t;
}
