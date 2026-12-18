import { describe, expect, it } from 'vitest';
import {
  cspHash,
  daysInMonth,
  formatIsoDate,
  isIsoDate,
  isIsoTime,
  isoDateOfMs,
  isUuid,
  parseIsoDate,
  randomId,
  sha256Hex,
  sha256HexSync,
  toBase64,
  uuid,
} from '@folio/shared/util';

describe('sha256', () => {
  it('matches the known vectors', async () => {
    const empty = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';
    const abc = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad';
    expect(sha256HexSync('')).toBe(empty);
    expect(sha256HexSync('abc')).toBe(abc);
    expect(await sha256Hex('abc')).toBe(abc);
  });

  it('gives the same result sync and through WebCrypto on multi-block UTF-8 input', async () => {
    const text = 'Smörgåsbord '.repeat(50) + '\u{1F600}';
    expect(sha256HexSync(text)).toBe(await sha256Hex(text));
    const bytes = new Uint8Array(1000).map((_, i) => i % 256);
    expect(sha256HexSync(bytes)).toBe(await sha256Hex(bytes));
  });

  it('builds CSP hashes', () => {
    expect(cspHash('')).toBe('sha256-47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU=');
    expect(toBase64(new Uint8Array([255, 0, 1]))).toBe('/wAB');
  });
});

describe('ids', () => {
  it('makes v4 UUIDs', () => {
    const a = uuid();
    expect(isUuid(a)).toBe(true);
    expect(a.charAt(14)).toBe('4');
    expect(uuid()).not.toBe(a);
    expect(isUuid('not-a-uuid')).toBe(false);
  });

  it('makes random [a-z0-9] strings of the asked length', () => {
    const id = randomId(40);
    expect(id).toMatch(/^[a-z0-9]{40}$/);
  });
});

describe('dates', () => {
  it('checks calendar days', () => {
    expect(isIsoDate('2024-02-29')).toBe(true);
    expect(isIsoDate('2023-02-29')).toBe(false);
    expect(isIsoDate('2000-02-29')).toBe(true);
    expect(isIsoDate('1900-02-29')).toBe(false);
    expect(isIsoDate('2024-13-01')).toBe(false);
    expect(isIsoDate('2024-1-01')).toBe(false);
    expect(parseIsoDate('2026-12-18')).toEqual({ year: 2026, month: 12, day: 18 });
    expect(daysInMonth(2026, 4)).toBe(30);
  });

  it('checks times', () => {
    expect(isIsoTime('09:30')).toBe(true);
    expect(isIsoTime('23:59:59')).toBe(true);
    expect(isIsoTime('24:00')).toBe(false);
    expect(isIsoTime('9:30')).toBe(false);
  });

  it('formats', () => {
    expect(formatIsoDate({ year: 2026, month: 1, day: 5 })).toBe('2026-01-05');
    expect(isoDateOfMs(Date.UTC(2026, 11, 18, 23, 59))).toBe('2026-12-18');
  });
});
