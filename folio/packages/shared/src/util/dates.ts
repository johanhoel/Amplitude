// Calendar values of the field types `date` and `time` (PLAN 9.5): ISO strings, checked without time zones.
// Formatting for people is @folio/shared/i18n's job.

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const ISO_TIME = /^([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?$/;

export interface CalendarDate {
  year: number;
  month: number;
  day: number;
}

/** Days in a month of the proleptic Gregorian calendar; `month` is 1 to 12. */
export function daysInMonth(year: number, month: number): number {
  if (month === 2) return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0 ? 29 : 28;
  return month === 4 || month === 6 || month === 9 || month === 11 ? 30 : 31;
}

/** Parses `YYYY-MM-DD` into its parts. Returns null for a malformed string or a day that does not exist. */
export function parseIsoDate(s: string): CalendarDate | null {
  const m = ISO_DATE.exec(s);
  if (m === null) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) return null;
  return { year, month, day };
}

/** True for a real calendar day written as `YYYY-MM-DD`. */
export function isIsoDate(s: string): boolean {
  return parseIsoDate(s) !== null;
}

/** True for `HH:MM` or `HH:MM:SS` on a 24-hour clock. */
export function isIsoTime(s: string): boolean {
  return ISO_TIME.test(s);
}

/** `YYYY-MM-DD` of a calendar date. */
export function formatIsoDate(d: CalendarDate): string {
  return `${String(d.year).padStart(4, '0')}-${String(d.month).padStart(2, '0')}-${String(d.day).padStart(2, '0')}`;
}

/** The UTC calendar day of a Unix millisecond timestamp, as `YYYY-MM-DD`. */
export function isoDateOfMs(ms: number): string {
  const d = new Date(ms);
  return formatIsoDate({ year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() });
}
