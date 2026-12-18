import { describe, expect, it } from 'vitest';
import { formatDate, formatDay, formatNumber, formatTime } from '@folio/shared/i18n';

const NBSP = '\u00a0';
// 2026-12-18 12:00 UTC
const noonUtc = Date.UTC(2026, 11, 18, 12, 0);
// 2026-12-31 23:30 UTC: already 2027 in Stockholm
const newYearsEve = Date.UTC(2026, 11, 31, 23, 30);

describe('formatDate', () => {
  it('writes a Finnish month name', () => {
    expect(formatDate(noonUtc, 'long', { locale: 'fi-FI', timeZone: 'Europe/Helsinki' })).toContain('joulukuuta');
  });

  it('writes Swedish and English long dates', () => {
    expect(formatDate(noonUtc, 'long', { locale: 'sv-SE', timeZone: 'Europe/Stockholm' })).toBe('18 december 2026');
    expect(formatDate(noonUtc, 'long', { locale: 'en-GB', timeZone: 'UTC' })).toBe('18 December 2026');
  });

  it('defaults to the long style', () => {
    expect(formatDate(noonUtc, undefined, { locale: 'en-GB', timeZone: 'UTC' })).toBe('18 December 2026');
  });

  it('uses the site timezone, not the server one', () => {
    expect(formatDate(newYearsEve, 'iso', { locale: 'sv-SE', timeZone: 'Europe/Stockholm' })).toBe('2027-01-01');
    expect(formatDate(newYearsEve, 'iso', { locale: 'sv-SE', timeZone: 'UTC' })).toBe('2026-12-31');
    expect(formatDate(newYearsEve, 'short', { locale: 'en-GB', timeZone: 'Europe/Stockholm' })).toBe('01/01/2027');
  });

  it('gives the calendar date for iso whatever the locale', () => {
    expect(formatDate(noonUtc, 'iso', { locale: 'ar', timeZone: 'UTC' })).toBe('2026-12-18');
    expect(formatDate(Date.parse('0005-01-02T12:00:00Z'), 'iso', { locale: 'en-GB', timeZone: 'UTC' })).toBe('0005-01-02');
  });

  it('falls back to UTC for an unknown timezone', () => {
    expect(formatDate(newYearsEve, 'iso', { locale: 'en-GB', timeZone: 'Mars/Olympus' })).toBe('2026-12-31');
  });

  it('gives an empty string for an invalid time', () => {
    expect(formatDate(Number.NaN, 'long', { locale: 'en-GB', timeZone: 'UTC' })).toBe('');
    expect(formatTime(Number.POSITIVE_INFINITY, 'short', { locale: 'en-GB', timeZone: 'UTC' })).toBe('');
  });
});

describe('formatTime', () => {
  it('writes the time of day in the site timezone', () => {
    expect(formatTime(noonUtc, 'short', { locale: 'sv-SE', timeZone: 'Europe/Stockholm' })).toBe('13:00');
    expect(formatTime(noonUtc, 'medium', { locale: 'fi-FI', timeZone: 'Europe/Helsinki' })).toBe('14.00.00');
  });
});

describe('formatDay', () => {
  it('formats a calendar day without a timezone shift', () => {
    expect(formatDay('2026-12-18', 'long', { locale: 'en-GB' })).toBe('18 December 2026');
    expect(formatDay('2026-01-01', 'long', { locale: 'sv-SE' })).toBe('1 januari 2026');
  });

  it('returns text that is not a real date unchanged', () => {
    expect(formatDay('2026-02-30', 'long', { locale: 'en-GB' })).toBe('2026-02-30');
    expect(formatDay('18/12/2026', 'long', { locale: 'en-GB' })).toBe('18/12/2026');
    expect(formatDay('', 'long', { locale: 'en-GB' })).toBe('');
  });
});

describe('formatNumber', () => {
  it('formats for the locale', () => {
    expect(formatNumber(1234.5, { locale: 'sv-SE' })).toBe(`1${NBSP}234,5`);
    expect(formatNumber(1234.5, { locale: 'en-GB' })).toBe('1,234.5');
  });

  it('passes other Intl options through', () => {
    expect(formatNumber(0.256, { locale: 'en-GB', style: 'percent' })).toBe('26%');
    expect(formatNumber(2026, { locale: 'sv-SE', useGrouping: false })).toBe('2026');
  });
});
