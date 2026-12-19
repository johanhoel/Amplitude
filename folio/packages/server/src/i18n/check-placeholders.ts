// Checks a translation against its English source (PLAN 11.1, 11.2, 11.3): the Translations screen refuses a
// save with 422 and the import lists the string under `rejected` when anything here is wrong. The same rules run
// over the shipped files in `npm run i18n:check`.
import {
  isMessage,
  isPluralMessage,
  missingPlaceholders,
  missingPluralCategories,
  type Message,
  type PluralCategory,
} from '@folio/shared/i18n';

/** Longest translation the Translations screen and the import take, per text (11.2). */
export const MAX_TRANSLATION_LENGTH = 2000;

export type TranslationProblem =
  | { code: 'not_a_message' }
  | { code: 'plural_expected' }
  | { code: 'plural_not_expected' }
  | { code: 'missing_placeholder'; placeholder: string }
  | { code: 'missing_plural_category'; category: PluralCategory }
  | { code: 'too_long'; maximum: number };

/**
 * What stops `value` from being saved as the translation of `source` in a language with the Intl `locale`.
 * Empty when it can be saved.
 *
 * - The value is text, or a plural object exactly when the source is one.
 * - Every `{placeholder}` of the source is used (in a plural, by any of its categories together).
 * - A plural has every category `Intl.PluralRules(locale)` uses.
 * - No text is longer than MAX_TRANSLATION_LENGTH.
 */
export function checkTranslation(source: Message, value: unknown, locale: string): TranslationProblem[] {
  if (!isMessage(value)) return [{ code: 'not_a_message' }];
  const problems: TranslationProblem[] = [];
  const sourcePlural = typeof source !== 'string';
  if (sourcePlural && !isPluralMessage(value)) problems.push({ code: 'plural_expected' });
  if (!sourcePlural && typeof value !== 'string') problems.push({ code: 'plural_not_expected' });
  for (const placeholder of missingPlaceholders(source, value)) problems.push({ code: 'missing_placeholder', placeholder });
  if (sourcePlural && isPluralMessage(value)) {
    for (const category of missingPluralCategories(value, locale)) problems.push({ code: 'missing_plural_category', category });
  }
  const texts = typeof value === 'string' ? [value] : Object.values(value).filter((v): v is string => typeof v === 'string');
  if (texts.some((text) => text.length > MAX_TRANSLATION_LENGTH)) {
    problems.push({ code: 'too_long', maximum: MAX_TRANSLATION_LENGTH });
  }
  return problems;
}
