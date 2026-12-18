// The built-in language list (PLAN 11.11): the languages Settings > Languages and the Translations screen offer.
// Every EU and EEA language, the other Nordic languages, and a few widely used ones, sorted by code.

import { baseLanguage } from './codes.js';
import type { BuiltinLanguage, TextDirection } from './types.js';

const ltr = 'ltr' as const;
const rtl = 'rtl' as const;

export const LANGUAGES: readonly BuiltinLanguage[] = Object.freeze(
  (
    [
      { code: 'ar', locale: 'ar', name: 'العربية', englishName: 'Arabic', dir: rtl },
      { code: 'bg', locale: 'bg-BG', name: 'Български', englishName: 'Bulgarian', dir: ltr },
      { code: 'ca', locale: 'ca-ES', name: 'Català', englishName: 'Catalan', dir: ltr },
      { code: 'cs', locale: 'cs-CZ', name: 'Čeština', englishName: 'Czech', dir: ltr },
      { code: 'da', locale: 'da-DK', name: 'Dansk', englishName: 'Danish', dir: ltr },
      { code: 'de', locale: 'de-DE', name: 'Deutsch', englishName: 'German', dir: ltr },
      { code: 'el', locale: 'el-GR', name: 'Ελληνικά', englishName: 'Greek', dir: ltr },
      { code: 'en', locale: 'en-GB', name: 'English', englishName: 'English', dir: ltr },
      { code: 'es', locale: 'es-ES', name: 'Español', englishName: 'Spanish', dir: ltr },
      { code: 'et', locale: 'et-EE', name: 'Eesti', englishName: 'Estonian', dir: ltr },
      { code: 'eu', locale: 'eu-ES', name: 'Euskara', englishName: 'Basque', dir: ltr },
      { code: 'fi', locale: 'fi-FI', name: 'Suomi', englishName: 'Finnish', dir: ltr },
      { code: 'fo', locale: 'fo-FO', name: 'Føroyskt', englishName: 'Faroese', dir: ltr },
      { code: 'fr', locale: 'fr-FR', name: 'Français', englishName: 'French', dir: ltr },
      { code: 'ga', locale: 'ga-IE', name: 'Gaeilge', englishName: 'Irish', dir: ltr },
      { code: 'gl', locale: 'gl-ES', name: 'Galego', englishName: 'Galician', dir: ltr },
      { code: 'he', locale: 'he-IL', name: 'עברית', englishName: 'Hebrew', dir: rtl },
      { code: 'hi', locale: 'hi-IN', name: 'हिन्दी', englishName: 'Hindi', dir: ltr },
      { code: 'hr', locale: 'hr-HR', name: 'Hrvatski', englishName: 'Croatian', dir: ltr },
      { code: 'hu', locale: 'hu-HU', name: 'Magyar', englishName: 'Hungarian', dir: ltr },
      { code: 'is', locale: 'is-IS', name: 'Íslenska', englishName: 'Icelandic', dir: ltr },
      { code: 'it', locale: 'it-IT', name: 'Italiano', englishName: 'Italian', dir: ltr },
      { code: 'ja', locale: 'ja-JP', name: '日本語', englishName: 'Japanese', dir: ltr },
      { code: 'kl', locale: 'kl-GL', name: 'Kalaallisut', englishName: 'Greenlandic', dir: ltr },
      { code: 'ko', locale: 'ko-KR', name: '한국어', englishName: 'Korean', dir: ltr },
      { code: 'lb', locale: 'lb-LU', name: 'Lëtzebuergesch', englishName: 'Luxembourgish', dir: ltr },
      { code: 'lt', locale: 'lt-LT', name: 'Lietuvių', englishName: 'Lithuanian', dir: ltr },
      { code: 'lv', locale: 'lv-LV', name: 'Latviešu', englishName: 'Latvian', dir: ltr },
      { code: 'mt', locale: 'mt-MT', name: 'Malti', englishName: 'Maltese', dir: ltr },
      { code: 'nb', locale: 'nb-NO', name: 'Norsk bokmål', englishName: 'Norwegian Bokmål', dir: ltr },
      { code: 'nl', locale: 'nl-NL', name: 'Nederlands', englishName: 'Dutch', dir: ltr },
      { code: 'nn', locale: 'nn-NO', name: 'Norsk nynorsk', englishName: 'Norwegian Nynorsk', dir: ltr },
      { code: 'pl', locale: 'pl-PL', name: 'Polski', englishName: 'Polish', dir: ltr },
      { code: 'pt', locale: 'pt-PT', name: 'Português', englishName: 'Portuguese', dir: ltr },
      { code: 'pt-br', locale: 'pt-BR', name: 'Português (Brasil)', englishName: 'Brazilian Portuguese', dir: ltr },
      { code: 'ro', locale: 'ro-RO', name: 'Română', englishName: 'Romanian', dir: ltr },
      { code: 'ru', locale: 'ru-RU', name: 'Русский', englishName: 'Russian', dir: ltr },
      { code: 'se', locale: 'se-NO', name: 'Davvisámegiella', englishName: 'Northern Sami', dir: ltr },
      { code: 'sk', locale: 'sk-SK', name: 'Slovenčina', englishName: 'Slovak', dir: ltr },
      { code: 'sl', locale: 'sl-SI', name: 'Slovenščina', englishName: 'Slovenian', dir: ltr },
      { code: 'sr', locale: 'sr-RS', name: 'Српски', englishName: 'Serbian', dir: ltr },
      { code: 'sv', locale: 'sv-SE', name: 'Svenska', englishName: 'Swedish', dir: ltr },
      { code: 'tr', locale: 'tr-TR', name: 'Türkçe', englishName: 'Turkish', dir: ltr },
      { code: 'uk', locale: 'uk-UA', name: 'Українська', englishName: 'Ukrainian', dir: ltr },
      { code: 'zh', locale: 'zh-CN', name: '中文', englishName: 'Chinese', dir: ltr },
    ] satisfies BuiltinLanguage[]
  ).map((l) => Object.freeze(l)),
);

const byCode = new Map(LANGUAGES.map((l) => [l.code, l]));

/** The built-in entry for a code, or undefined when the list does not have it. */
export function findLanguage(code: string): BuiltinLanguage | undefined {
  return byCode.get(code);
}

/** The Intl locale for a code: from the list, else the code itself, which Intl reads as a language tag
 * ('de-at' works as 'de-AT'). */
export function localeFor(code: string): string {
  return byCode.get(code)?.locale ?? code;
}

/** The writing direction for a code: from the list, else from its base language, else 'ltr'. */
export function languageDir(code: string): TextDirection {
  const base = baseLanguage(code);
  return (byCode.get(code) ?? (base === null ? undefined : byCode.get(base)))?.dir ?? 'ltr';
}
