// Language codes (PLAN 11.1, 11.12).

/** A Folio language code: lowercase language, optionally a lowercase subtag ('sv', 'nb', 'pt-br'). */
export const LANGUAGE_CODE_RE = /^[a-z]{2,3}(-[a-z0-9]{2,8})?$/;

/** True when `code` has the form of a language code. Whether it is a content language is the server's call. */
export function isLanguageCode(code: string): boolean {
  return LANGUAGE_CODE_RE.test(code);
}

/** The base language of a code with a subtag ('pt-br' gives 'pt'), or null when it has none. */
export function baseLanguage(code: string): string | null {
  const dash = code.indexOf('-');
  return dash > 0 ? code.slice(0, dash) : null;
}
