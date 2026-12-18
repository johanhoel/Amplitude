// Types of the UI string catalogs (PLAN 11.1).

/** The categories Intl.PluralRules can select. */
export type PluralCategory = 'zero' | 'one' | 'two' | 'few' | 'many' | 'other';

/** A plural message: one text per category the language uses. `other` is the fallback and always present. */
export type PluralMessage = { readonly [C in PluralCategory]?: string };

/** A catalog value: text with `{name}` placeholders, or a plural message. */
export type Message = string | PluralMessage;

/** A flat catalog: one file (`locales/admin/<area>/<lang>.json`) or the files of a domain merged. */
export type Catalog = Readonly<Record<string, Message>>;

/** The strings of one domain (`admin`, `site`, `templates`, `theme.<id>`, `plugin.<id>`), by language code. */
export interface DomainCatalogs {
  /** The shipped files, every area of the domain merged. */
  shipped: Readonly<Record<string, Catalog>>;
  /** Overrides from the Translations screen (`string_translations`). */
  overrides?: Readonly<Record<string, Catalog>>;
}

export type TranslateVars = Readonly<Record<string, string | number>>;

/** `t(key, vars?)`: the text for a key, or the key itself when no catalog has it. */
export type Translate = (key: string, vars?: TranslateVars) => string;

export interface TranslatorOptions {
  /** One domain, or a chain searched in order: `theme.<id>`, then `theme.<parent>`, then `site` (11.1). */
  catalogs: DomainCatalogs | readonly DomainCatalogs[];
  /** Catalog language code: 'sv', 'pt-br'. */
  lang: string;
  /** Intl locale for plurals and numbers: 'sv-SE'. */
  locale: string;
  /** Called the first time a key is missing everywhere. The default writes one console warning per key. */
  onMissing?: (key: string, lang: string) => void;
}

/** What `GET /api/v1/i18n/bundle?lang=&domains=` returns: each domain's catalog with the fallbacks of 11.1
 * applied (`resolveCatalog`). */
export interface I18nBundle {
  lang: string;
  catalogs: Readonly<Record<string, Catalog>>;
}
