import { describe, expect, it } from 'vitest';
import {
  LANGUAGES, LANGUAGE_CODE_RE, baseLanguage, findLanguage, isLanguageCode, languageDir, localeFor,
} from '@folio/shared/lang';

// Every EU and EEA language (PLAN 11.11).
const EU_EEA = [
  'bg', 'hr', 'cs', 'da', 'nl', 'en', 'et', 'fi', 'fr', 'de', 'el', 'hu', 'ga', 'it', 'lv', 'lt', 'mt', 'pl',
  'pt', 'ro', 'sk', 'sl', 'es', 'sv', 'nb', 'nn', 'is',
];
const NAMED = ['is', 'nn', 'fo', 'se', 'kl', 'uk', 'tr', 'ar', 'he', 'ja', 'zh'];

describe('the built-in language list', () => {
  it('has about 45 entries with unique, valid codes, sorted by code', () => {
    expect(LANGUAGES.length).toBeGreaterThanOrEqual(40);
    expect(LANGUAGES.length).toBeLessThanOrEqual(50);
    const codes = LANGUAGES.map((l) => l.code);
    expect(new Set(codes).size).toBe(codes.length);
    expect([...codes].sort()).toEqual(codes);
    for (const code of codes) expect(code).toMatch(LANGUAGE_CODE_RE);
  });

  it('includes every EU and EEA language and the ones the plan names', () => {
    for (const code of [...EU_EEA, ...NAMED]) expect(findLanguage(code), code).toBeDefined();
  });

  it('gives each entry a locale Intl accepts for the same language, and both names', () => {
    for (const l of LANGUAGES) {
      expect(() => Intl.getCanonicalLocales(l.locale), l.code).not.toThrow();
      expect(new Intl.Locale(l.locale).language).toBe(baseLanguage(l.code) ?? l.code);
      expect(l.name.length).toBeGreaterThan(0);
      expect(l.englishName.length).toBeGreaterThan(0);
    }
  });

  it('writes Arabic and Hebrew right to left, the rest left to right', () => {
    const rtl = LANGUAGES.filter((l) => l.dir === 'rtl').map((l) => l.code);
    expect(rtl).toEqual(['ar', 'he']);
  });

  it('has the native names of the shipped languages', () => {
    expect(findLanguage('sv')).toEqual({ code: 'sv', locale: 'sv-SE', name: 'Svenska', englishName: 'Swedish', dir: 'ltr' });
    expect(findLanguage('nb')?.name).toBe('Norsk bokmål');
    expect(findLanguage('da')?.name).toBe('Dansk');
    expect(findLanguage('fi')?.name).toBe('Suomi');
    expect(findLanguage('se')?.englishName).toBe('Northern Sami');
  });

  it('cannot be changed at run time', () => {
    expect(Object.isFrozen(LANGUAGES)).toBe(true);
    expect(LANGUAGES.every((l) => Object.isFrozen(l))).toBe(true);
  });
});

describe('codes, locales and direction', () => {
  it('checks the code form of PLAN 11.12', () => {
    for (const ok of ['sv', 'nb', 'fil', 'pt-br', 'zh-hant', 'es-419']) expect(isLanguageCode(ok), ok).toBe(true);
    for (const bad of ['SV', 'sv_SE', 'swedish', 's', 'pt-', 'pt-b', '../en', 'sv-se-x']) expect(isLanguageCode(bad), bad).toBe(false);
  });

  it('finds the base language', () => {
    expect(baseLanguage('pt-br')).toBe('pt');
    expect(baseLanguage('sv')).toBeNull();
  });

  it('gives a locale for any code', () => {
    expect(localeFor('fi')).toBe('fi-FI');
    expect(localeFor('pt-br')).toBe('pt-BR');
    expect(localeFor('de-at')).toBe('de-at');
    expect(localeFor('xx')).toBe('xx');
  });

  it('gives a direction for any code', () => {
    expect(languageDir('ar')).toBe('rtl');
    expect(languageDir('ar-eg')).toBe('rtl');
    expect(languageDir('sv')).toBe('ltr');
    expect(languageDir('xx')).toBe('ltr');
  });
});
