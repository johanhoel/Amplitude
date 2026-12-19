// Placeholders (PLAN 11.1, 11.2): `{name}` in a message takes `vars.name`; numbers go through
// Intl.NumberFormat(locale).

import { numberFormat } from './intl.js';
import type { Message, TranslateVars } from './types.js';

const PLACEHOLDER = /\{([A-Za-z_][A-Za-z0-9_]*)\}/g;

/** Replaces each `{name}` that `vars` has. Strings go in as they are (escaping is the renderer's job);
 * numbers are formatted for the locale. A placeholder without a value stays as written. */
export function interpolate(text: string, vars: TranslateVars | undefined, locale: string): string {
  if (vars === undefined || !text.includes('{')) return text;
  return text.replace(PLACEHOLDER, (whole, name: string) => {
    if (!Object.hasOwn(vars, name)) return whole;
    const value = vars[name];
    if (typeof value === 'number') return numberFormat(locale).format(value);
    return value === undefined ? whole : String(value);
  });
}

function textsOf(message: Message): string[] {
  return typeof message === 'string'
    ? [message]
    : Object.values(message).filter((v): v is string => typeof v === 'string');
}

/** The placeholder names of a message in order of first use, each once. For a plural message, those of every
 * category together. */
export function placeholders(message: Message): string[] {
  const seen = new Set<string>();
  for (const text of textsOf(message)) {
    for (const m of text.matchAll(PLACEHOLDER)) if (m[1] !== undefined) seen.add(m[1]);
  }
  return [...seen];
}

/**
 * The placeholders of `source` (the English text) that `translation` lacks: the Translations screen refuses
 * such a save with 422 and `npm run i18n:check` fails on it. A plural translation counts the placeholders of
 * all its categories together, so a language may write its `one` form without `{count}`.
 */
export function missingPlaceholders(source: Message, translation: Message): string[] {
  const have = new Set(placeholders(translation));
  return placeholders(source).filter((name) => !have.has(name));
}
