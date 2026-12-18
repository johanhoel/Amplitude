// hreflang values for alternates and switcher links (PLAN 11.9).

/** The hreflang of the alternate that points at the default language's version. */
export const X_DEFAULT = 'x-default';

/**
 * The hreflang value for a language code, in the usual BCP 47 case: 'sv' stays 'sv', 'pt-br' gives 'pt-BR',
 * 'zh-hant' gives 'zh-Hant'. Browsers and crawlers ignore case; this only keeps the markup conventional.
 */
export function hreflang(code: string): string {
  const [language = '', ...subtags] = code.toLowerCase().split('-');
  const rest = subtags.map((tag) => {
    if (/^[a-z]{2}$/.test(tag)) return tag.toUpperCase();
    if (/^[a-z]{4}$/.test(tag)) return tag.charAt(0).toUpperCase() + tag.slice(1);
    return tag;
  });
  return [language, ...rest].join('-');
}
