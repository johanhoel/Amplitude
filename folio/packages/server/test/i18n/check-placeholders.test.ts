import { describe, expect, it } from 'vitest';
import { checkTranslation, MAX_TRANSLATION_LENGTH } from '../../src/i18n/check-placeholders.js';

describe('checkTranslation (PLAN 11.1, 11.2)', () => {
  it('accepts a text with every placeholder', () => {
    expect(checkTranslation('Saved {time}', 'Sparat {time}', 'sv-SE')).toEqual([]);
  });

  it('names a placeholder the translation lost', () => {
    expect(checkTranslation('{count} pages by {name}', 'sidor av {name}', 'sv-SE')).toEqual([
      { code: 'missing_placeholder', placeholder: 'count' },
    ]);
  });

  it('accepts a plural whose categories use the placeholders together', () => {
    const source = { one: '{count} page', other: '{count} pages' };
    expect(checkTranslation(source, { one: 'en sida', other: '{count} sidor' }, 'sv-SE')).toEqual([]);
  });

  it('asks for every plural category of the language', () => {
    const source = { one: '{count} page', other: '{count} pages' };
    expect(checkTranslation(source, { one: '{count} strona', other: '{count} stron' }, 'pl-PL')).toEqual([
      { code: 'missing_plural_category', category: 'few' },
      { code: 'missing_plural_category', category: 'many' },
    ]);
  });

  it('keeps plurals and texts apart', () => {
    expect(checkTranslation({ one: '{count} page', other: '{count} pages' }, '{count} sidor', 'sv-SE')).toEqual([
      { code: 'plural_expected' },
    ]);
    expect(checkTranslation('Pages', { one: 'Sida', other: 'Sidor' }, 'sv-SE')).toEqual([
      { code: 'plural_not_expected' },
    ]);
  });

  it('refuses a value that is not a message and a text that is too long', () => {
    expect(checkTranslation('Pages', 3, 'sv-SE')).toEqual([{ code: 'not_a_message' }]);
    expect(checkTranslation('Pages', { one: 'Sida' }, 'sv-SE')).toEqual([{ code: 'not_a_message' }]);
    expect(checkTranslation('Pages', 'x'.repeat(MAX_TRANSLATION_LENGTH + 1), 'sv-SE')).toEqual([
      { code: 'too_long', maximum: MAX_TRANSLATION_LENGTH },
    ]);
    expect(checkTranslation('Pages', 'x'.repeat(MAX_TRANSLATION_LENGTH), 'sv-SE')).toEqual([]);
  });
});
