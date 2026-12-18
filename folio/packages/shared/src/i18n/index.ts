// @folio/shared/i18n (PLAN 11.1): createTranslator, plural rules, interpolation, formatDate and formatNumber,
// and the names of domains, areas and keys.

export type {
  Catalog, DomainCatalogs, I18nBundle, Message, PluralCategory, PluralMessage, Translate, TranslateVars,
  TranslatorOptions,
} from './types.js';
export { createTranslator, resolveCatalog, fallbackLanguages } from './translator.js';
export {
  PLURAL_CATEGORIES, isPluralMessage, isMessage, pluralCategories, selectPlural, pickPlural, missingPluralCategories,
} from './plural.js';
export { interpolate, placeholders, missingPlaceholders } from './interpolate.js';
export { formatDate, formatTime, formatDay, formatNumber } from './format.js';
export type { DateStyle, TimeStyle, DateFormatOptions } from './format.js';
export {
  SOURCE_LANGUAGE, SHIPPED_LANGUAGES, ADMIN_AREAS, CORE_DOMAINS, LITERAL_PREFIX,
  themeDomain, pluginDomain, parseDomain, themeDomains, pluginDomains, areaOfKey, serverErrorKey, validationKey,
  templatesGroupOf, isLiteral,
} from './keys.js';
export type { ShippedLanguage, AdminArea, CoreDomain, DomainInfo } from './keys.js';
