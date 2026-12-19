// datetime fields store Unix milliseconds (PLAN 9.5); the admin shows and reads them in the site's time zone, which
// may differ from the browser's.

const PARTS = ['year', 'month', 'day', 'hour', 'minute'] as const;

function wallClock(ms: number, timeZone: string): Record<(typeof PARTS)[number], number> {
  const format = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  const out = { year: 0, month: 0, day: 0, hour: 0, minute: 0 };
  for (const part of format.formatToParts(new Date(ms))) {
    if ((PARTS as readonly string[]).includes(part.type)) out[part.type as (typeof PARTS)[number]] = Number(part.value);
  }
  return out;
}

const pad = (n: number, width = 2) => String(n).padStart(width, '0');

/** '2026-12-03T14:30' for a datetime-local input, in `timeZone`. */
export function toZonedInput(ms: number, timeZone: string): string {
  const w = wallClock(ms, timeZone);
  return `${pad(w.year, 4)}-${pad(w.month)}-${pad(w.day)}T${pad(w.hour)}:${pad(w.minute)}`;
}

/** The instant a datetime-local value names in `timeZone`; null when the text is not a date and time. */
export function fromZonedInput(text: string, timeZone: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(text);
  if (!m) return null;
  const asUtc = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]));
  // The zone's offset at that moment, found by comparing its wall clock with UTC; twice, for DST edges.
  let guess = asUtc;
  for (let i = 0; i < 2; i++) {
    const w = wallClock(guess, timeZone);
    const shown = Date.UTC(w.year, w.month - 1, w.day, w.hour, w.minute);
    guess += asUtc - shown;
  }
  return guess;
}
