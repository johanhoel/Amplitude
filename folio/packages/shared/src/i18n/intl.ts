// Cached Intl objects. Building one costs far more than using it, and the same few locales come back all day.

const cache = new Map<string, unknown>();

function cached<T>(kind: string, locale: string, options: object | undefined, make: (l: string) => T): T {
  const id = `${kind}|${locale}|${options === undefined ? '' : JSON.stringify(options)}`;
  const hit = cache.get(id);
  if (hit !== undefined) return hit as T;
  let made: T;
  try {
    made = make(locale);
  } catch (_e) {
    // An invalid locale tag (a bad row or option) falls back to English rather than breaking the page.
    made = make('en');
  }
  cache.set(id, made);
  return made;
}

export function pluralRules(locale: string): Intl.PluralRules {
  return cached('plural', locale, undefined, (l) => new Intl.PluralRules(l));
}

export function numberFormat(locale: string, options?: Intl.NumberFormatOptions): Intl.NumberFormat {
  return cached('number', locale, options, (l) => new Intl.NumberFormat(l, options));
}

export function dateTimeFormat(locale: string, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  return cached('datetime', locale, options, (l) => new Intl.DateTimeFormat(l, options));
}
