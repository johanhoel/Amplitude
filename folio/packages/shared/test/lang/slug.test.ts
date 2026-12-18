import { describe, expect, it } from 'vitest';
import { slugify } from '@folio/shared/lang';

describe('slugify (PLAN 11.5)', () => {
  it('writes the example of the plan', () => {
    expect(slugify('Över ön', 'sv')).toBe('over-on');
  });

  it('uses the Swedish and Finnish map', () => {
    expect(slugify('Tjänster och åtaganden', 'sv')).toBe('tjanster-och-ataganden');
    expect(slugify('Yhteystiedot ja hinnasto Äänekoskella', 'fi')).toBe('yhteystiedot-ja-hinnasto-aanekoskella');
  });

  it('uses the Danish and Norwegian map', () => {
    expect(slugify('Ærø og Søen på Øen', 'da')).toBe('aero-og-soen-pa-oen');
    expect(slugify('Blåbærsyltetøy', 'nb')).toBe('blabaersyltetoy');
    expect(slugify('Kvæfjord', 'nn')).toBe('kvaefjord');
  });

  it('uses the Icelandic and Faroese map', () => {
    expect(slugify('Þórður og Ögmundur í Eyjafirði', 'is')).toBe('thordur-og-ogmundur-i-eyjafirdi');
    expect(slugify('Føroyar og Tórshavn', 'fo')).toBe('foroyar-og-torshavn');
  });

  it('uses the German map', () => {
    expect(slugify('Über die Größe', 'de')).toBe('ueber-die-groesse');
    expect(slugify('Öffnungszeiten', 'de')).toBe('oeffnungszeiten');
    expect(slugify('Öffnungszeiten', 'sv')).toBe('offnungszeiten');
  });

  it('reads a regional code through its base language', () => {
    expect(slugify('Über uns', 'de-at')).toBe('ueber-uns');
    expect(slugify('Över oss', 'sv-fi')).toBe('over-oss');
  });

  it('drops the diacritics of other Latin letters', () => {
    expect(slugify('Crème brûlée à la carte')).toBe('creme-brulee-a-la-carte');
    expect(slugify('Łódź i Kraków', 'pl')).toBe('lodz-i-krakow');
    expect(slugify('Čeština a Slovenčina', 'cs')).toBe('cestina-a-slovencina');
    expect(slugify('İstanbul', 'tr')).toBe('istanbul');
  });

  it('drops letters of other scripts', () => {
    expect(slugify('日本語')).toBe('');
    expect(slugify('Café 東京 2026')).toBe('cafe-2026');
  });

  it('joins words with single dashes and trims them', () => {
    expect(slugify('  --Hello,   World!--  ')).toBe('hello-world');
    expect(slugify('Prices 10–20 € / month')).toBe('prices-10-20-month');
    expect(slugify('a_b.c')).toBe('a-b-c');
  });

  it('drops apostrophes inside words', () => {
    expect(slugify("Anna's bakery")).toBe('annas-bakery');
    expect(slugify('Anna’s bakery')).toBe('annas-bakery');
  });

  it('gives an empty string when nothing is left', () => {
    expect(slugify('')).toBe('');
    expect(slugify('!!!')).toBe('');
  });

  it('keeps an existing slug as it is', () => {
    expect(slugify('privacy-policy', 'sv')).toBe('privacy-policy');
    expect(slugify('harbour-bakery')).toBe('harbour-bakery');
  });
});
