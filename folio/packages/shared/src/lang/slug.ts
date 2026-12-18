// Slugs per language (PLAN 11.5): lowercase, transliterate, join with dashes.

import { baseLanguage } from './codes.js';

type CharMap = Readonly<Record<string, string>>;

// Letters each language writes out its own way. Applied to lowercase text before anything else.
const NORDIC_EAST: CharMap = { ä: 'a', ö: 'o', å: 'a' };
const NORDIC_WEST: CharMap = { æ: 'ae', ø: 'o', å: 'a' };
const INSULAR: CharMap = { þ: 'th', ð: 'd', æ: 'ae', ö: 'o' };
const GERMAN: CharMap = { ä: 'ae', ö: 'oe', ü: 'ue', ß: 'ss' };

const BY_LANGUAGE: Readonly<Record<string, CharMap>> = {
  sv: NORDIC_EAST, fi: NORDIC_EAST,
  da: NORDIC_WEST, nb: NORDIC_WEST, nn: NORDIC_WEST,
  is: INSULAR, fo: INSULAR,
  de: GERMAN,
};

// Latin letters that NFD does not split into a base letter and a mark: letters with a stroke, the dotless i,
// and the ligatures. Used for every language after its own map, so 'Łódź' gives 'lodz' rather than 'odz'.
const LATIN_WHOLE: CharMap = {
  ł: 'l', đ: 'd', ħ: 'h', ŧ: 't', ø: 'o', ı: 'i', ƀ: 'b', ɨ: 'i',
  æ: 'ae', œ: 'oe', ß: 'ss', þ: 'th', ð: 'd',
};

function mapChars(text: string, map: CharMap): string {
  let out = '';
  for (const ch of text) out += map[ch] ?? ch;
  return out;
}

/**
 * The slug of `text` in language `lang` (11.5). "Över ön" gives 'over-on'. Apostrophes are dropped
 * ("Anna's" gives 'annas'); other spaces, punctuation and symbols separate words; letters of other scripts are
 * dropped. The result may be '' (a post then uses its id).
 */
export function slugify(text: string, lang?: string): string {
  let s = text.toLowerCase();
  const own = lang === undefined ? undefined : BY_LANGUAGE[lang] ?? BY_LANGUAGE[baseLanguage(lang) ?? ''];
  if (own) s = mapChars(s, own);
  s = mapChars(s, LATIN_WHOLE);
  s = s.normalize('NFD').replace(/\p{M}/gu, '');
  s = s.replace(/['\u2019]/g, '');
  s = s.replace(/[\p{Z}\p{P}\p{S}\p{Cc}]+/gu, '-');
  s = s.replace(/[^a-z0-9-]/g, '');
  return s.replace(/-+/g, '-').replace(/^-|-$/g, '');
}
