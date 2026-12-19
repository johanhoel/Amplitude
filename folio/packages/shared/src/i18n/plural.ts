// Plural messages (PLAN 11.1): Intl.PluralRules picks the category, `other` is the fallback.

import { pluralRules } from './intl.js';
import type { Message, PluralCategory, PluralMessage } from './types.js';

export const PLURAL_CATEGORIES: readonly PluralCategory[] = ['zero', 'one', 'two', 'few', 'many', 'other'];

/** True for a plural message: an object whose values are strings, keyed by plural categories, with `other`. */
export function isPluralMessage(value: unknown): value is PluralMessage {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const entries = Object.entries(value);
  return (
    entries.length > 0 &&
    typeof (value as PluralMessage).other === 'string' &&
    entries.every(([k, v]) => (PLURAL_CATEGORIES as readonly string[]).includes(k) && typeof v === 'string')
  );
}

/** True for a value `t()` can use: a string or a plural message. */
export function isMessage(value: unknown): value is Message {
  return typeof value === 'string' || isPluralMessage(value);
}

/** The categories a language uses, as `Intl.PluralRules(locale).resolvedOptions().pluralCategories`. */
export function pluralCategories(locale: string): PluralCategory[] {
  return [...pluralRules(locale).resolvedOptions().pluralCategories] as PluralCategory[];
}

/** The category for a count in a locale ('is', 21 gives 'one'). */
export function selectPlural(locale: string, count: number): PluralCategory {
  return pluralRules(locale).select(count) as PluralCategory;
}

/** The text of a plural message for a count: its category, else `other`. A count that is not a number
 * (missing, or a string that is not numeric) gives `other`. */
export function pickPlural(message: PluralMessage, locale: string, count: unknown): string {
  const n = typeof count === 'number' ? count : typeof count === 'string' && count.trim() !== '' ? Number(count) : NaN;
  if (Number.isFinite(n)) {
    const text = message[selectPlural(locale, n)];
    if (text !== undefined) return text;
  }
  return message.other ?? '';
}

/** The categories of the language that a plural message lacks (what `npm run i18n:check` fails on). */
export function missingPluralCategories(message: PluralMessage, locale: string): PluralCategory[] {
  return pluralCategories(locale).filter((c) => typeof message[c] !== 'string');
}
