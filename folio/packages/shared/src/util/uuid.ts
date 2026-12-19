// Random ids from WebCrypto, which Node 22 and every browser Folio supports have as the global `crypto`.

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/** Fills a new array with random bytes. */
export function randomBytes(length: number): Uint8Array {
  const out = new Uint8Array(length);
  crypto.getRandomValues(out);
  return out;
}

/** A random version 4 UUID in lower case (translation groups, PLAN 5.1). */
export function uuid(): string {
  const b = randomBytes(16);
  b[6] = ((b[6] ?? 0) & 0x0f) | 0x40;
  b[8] = ((b[8] ?? 0) & 0x3f) | 0x80;
  const hex = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** True for a lower-case UUID string of versions 1 to 8. */
export function isUuid(s: string): boolean {
  return UUID_RE.test(s);
}

const ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789';

/**
 * A random string of `length` characters from [a-z0-9], with no modulo bias. Block ids (PLAN 4.1) and upload file
 * names (D20) use it.
 */
export function randomId(length: number): string {
  let out = '';
  while (out.length < length) {
    for (const byte of randomBytes(length * 2)) {
      // 252 is the largest multiple of 36 below 256; bytes at or above it would skew the result.
      if (byte < 252) out += ALPHABET.charAt(byte % 36);
      if (out.length === length) break;
    }
  }
  return out;
}
