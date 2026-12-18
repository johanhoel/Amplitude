// Types of the language list and the content languages (PLAN 11.4, 11.11, 7.4).

/** Writing direction. The public site sets `dir` from the list; the admin stays LTR in v1. */
export type TextDirection = 'ltr' | 'rtl';

/** One entry of the built-in language list (11.11). */
export interface BuiltinLanguage {
  code: string;            // Folio language code, LANGUAGE_CODE_RE: 'sv', 'pt-br'
  locale: string;          // Intl locale: 'sv-SE'
  name: string;            // native name: 'Svenska'
  englishName: string;     // 'Swedish'
  dir: TextDirection;
}

/** What a missing translation shows: the default-language content, or that language's 404 page (11.9). */
export type MissingTranslation = 'fallback' | '404';

/** A content language as `GET /api/v1/languages` returns it: a `languages` row (5.1, 11.4). */
export interface ContentLanguage {
  code: string;
  locale: string;
  name: string;
  urlPrefix: string;       // not used for the default language
  public: boolean;         // hidden from visitors until it is public
  position: number;
  isDefault: boolean;
}

/** `GET` and `PUT /api/v1/settings/languages`: the options default_language, missing_translation and
 * browser_language_redirect (5.4, 11.4). */
export interface LanguageSettings {
  defaultLanguage: string;
  missingTranslation: MissingTranslation;
  browserRedirect: boolean;
}
