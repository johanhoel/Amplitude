// @folio/shared/lang (PLAN 11.4, 11.5, 11.9, 11.11, 11.12): the built-in language list, language codes,
// slugs per language and hreflang values.

export type { BuiltinLanguage, ContentLanguage, LanguageSettings, MissingTranslation, TextDirection } from './types.js';
export { LANGUAGE_CODE_RE, isLanguageCode, baseLanguage } from './codes.js';
export { LANGUAGES, findLanguage, localeFor, languageDir } from './languages.js';
export { slugify } from './slug.js';
export { X_DEFAULT, hreflang } from './hreflang.js';
export { matchAcceptLanguage } from './accept.js';
