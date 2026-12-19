// Dates and numbers (PLAN 11.1, D28): Intl presets in the site timezone, never PHP-style tokens.

import { dateTimeFormat, numberFormat } from './intl.js';

/** The `date_style` option (5.4). `iso` gives the calendar date, YYYY-MM-DD. */
export type DateStyle = 'long' | 'medium' | 'short' | 'iso';
/** The `time_style` option (5.4). */
export type TimeStyle = 'short' | 'medium';

export interface DateFormatOptions {
  locale: string;          // Intl locale: 'fi-FI'
  timeZone: string;        // IANA name, the `timezone` option: 'Europe/Helsinki'
}

const validZones = new Map<string, boolean>();

/** The zone if Intl knows it, else 'UTC', so a bad option never breaks a page. */
function safeTimeZone(timeZone: string): string {
  let ok = validZones.get(timeZone);
  if (ok === undefined) {
    try {
      new Intl.DateTimeFormat('en', { timeZone });
      ok = true;
    } catch (_e) {
      ok = false;
    }
    validZones.set(timeZone, ok);
  }
  return ok ? timeZone : 'UTC';
}

function isoDay(ms: number, timeZone: string): string {
  const parts = dateTimeFormat('en-US', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(ms);
  const part = (type: Intl.DateTimeFormatPartTypes): string => parts.find((p) => p.type === type)?.value ?? '';
  return `${part('year').padStart(4, '0')}-${part('month')}-${part('day')}`;
}

/**
 * A date (no time) in the locale and the site timezone: `long` gives '18. joulukuuta 2026' in fi-FI, `iso`
 * gives '2026-12-18'. An invalid time gives ''.
 */
export function formatDate(ms: number, style: DateStyle = 'long', opts: DateFormatOptions): string {
  if (!Number.isFinite(ms)) return '';
  const timeZone = safeTimeZone(opts.timeZone);
  if (style === 'iso') return isoDay(ms, timeZone);
  return dateTimeFormat(opts.locale, { dateStyle: style, timeZone }).format(ms);
}

/** A time of day in the locale and the site timezone ('14:05' in sv-SE with `short`). An invalid time gives ''. */
export function formatTime(ms: number, style: TimeStyle = 'short', opts: DateFormatOptions): string {
  if (!Number.isFinite(ms)) return '';
  return dateTimeFormat(opts.locale, { timeStyle: style, timeZone: safeTimeZone(opts.timeZone) }).format(ms);
}

/**
 * A calendar day written YYYY-MM-DD (a `date` field value) in the locale, with no timezone shift: the day stays
 * the day it names wherever the site is. Text that is not a real date comes back unchanged.
 */
export function formatDay(isoDate: string, style: Exclude<DateStyle, 'iso'> = 'long', opts: { locale: string }): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!m) return isoDate;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const ms = Date.UTC(y, mo - 1, d);
  const back = new Date(ms);
  if (back.getUTCFullYear() !== y || back.getUTCMonth() !== mo - 1 || back.getUTCDate() !== d) return isoDate;
  return dateTimeFormat(opts.locale, { dateStyle: style, timeZone: 'UTC' }).format(ms);
}

/** A number in the locale ('1 234,5' in sv-SE). Other Intl.NumberFormat options pass through. */
export function formatNumber(n: number, opts: { locale: string } & Intl.NumberFormatOptions): string {
  const { locale, ...options } = opts;
  return numberFormat(locale, Object.keys(options).length > 0 ? options : undefined).format(n);
}
