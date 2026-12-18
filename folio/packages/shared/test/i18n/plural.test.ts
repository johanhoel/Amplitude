import { describe, expect, it } from 'vitest';
import {
  createTranslator, isPluralMessage, missingPluralCategories, pickPlural, pluralCategories, selectPlural,
  type DomainCatalogs,
} from '@folio/shared/i18n';

// PLAN 11.13 `plural`: 1, 2 and 21 in the five shipped languages and Icelandic; Icelandic 21 is `one`.
const cases: [lang: string, locale: string, expected: [one: string, two: string, twentyOne: string]][] = [
  ['en', 'en-GB', ['one', 'other', 'other']],
  ['sv', 'sv-SE', ['one', 'other', 'other']],
  ['nb', 'nb-NO', ['one', 'other', 'other']],
  ['da', 'da-DK', ['one', 'other', 'other']],
  ['fi', 'fi-FI', ['one', 'other', 'other']],
  ['is', 'is-IS', ['one', 'other', 'one']],
];

describe('plural rules', () => {
  it.each(cases)('%s selects the right category for 1, 2 and 21', (_lang, locale, expected) => {
    expect([selectPlural(locale, 1), selectPlural(locale, 2), selectPlural(locale, 21)]).toEqual(expected);
  });

  it.each(cases)('%s plural messages read right through t()', (lang, locale, expected) => {
    const catalogs: DomainCatalogs = {
      shipped: { [lang]: { 'content.pages.count': { one: 'one:{count}', other: 'other:{count}' } } },
    };
    const t = createTranslator({ catalogs, lang, locale, onMissing: () => {} });
    expect([1, 2, 21].map((count) => t('content.pages.count', { count }))).toEqual(
      expected.map((c, i) => `${c}:${[1, 2, 21][i]}`),
    );
  });

  it('lists the categories each language uses', () => {
    expect(pluralCategories('sv-SE').sort()).toEqual(['one', 'other']);
    expect(pluralCategories('is-IS').sort()).toEqual(['one', 'other']);
    expect(pluralCategories('pl-PL').sort()).toEqual(['few', 'many', 'one', 'other']);
    expect(pluralCategories('ja-JP')).toEqual(['other']);
  });

  it('names the categories a plural message lacks', () => {
    expect(missingPluralCategories({ one: 'a', other: 'b' }, 'sv-SE')).toEqual([]);
    expect(missingPluralCategories({ one: 'a', other: 'b' }, 'pl-PL').sort()).toEqual(['few', 'many']);
  });

  it('recognises plural messages', () => {
    expect(isPluralMessage({ one: 'a', other: 'b' })).toBe(true);
    expect(isPluralMessage({ other: 'b' })).toBe(true);
    expect(isPluralMessage({ one: 'a' })).toBe(false);
    expect(isPluralMessage({ one: 'a', other: 'b', lots: 'c' })).toBe(false);
    expect(isPluralMessage({ one: 1, other: 'b' })).toBe(false);
    expect(isPluralMessage(['a'])).toBe(false);
    expect(isPluralMessage('a')).toBe(false);
    expect(isPluralMessage(null)).toBe(false);
  });

  it('picks other for a count that is not a finite number', () => {
    expect(pickPlural({ one: 'a', other: 'b' }, 'en', Number.NaN)).toBe('b');
    expect(pickPlural({ one: 'a', other: 'b' }, 'en', undefined)).toBe('b');
    expect(pickPlural({ one: 'a', other: 'b' }, 'en', '')).toBe('b');
  });

  it('falls back to English rules for a locale tag Intl refuses', () => {
    expect(selectPlural('not a locale!', 1)).toBe('one');
  });
});
