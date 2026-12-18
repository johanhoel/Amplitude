// Webhook signatures (PLAN 9.11, 13.13): `X-Folio-Signature: sha256=<hex HMAC-SHA256 of the raw body>` with the
// webhook's secret. Receivers check it in constant time.
import { createHmac, timingSafeEqual } from 'node:crypto';

export const SIGNATURE_HEADER = 'X-Folio-Signature';

/** The header value for a body. */
export function signPayload(body: string | Buffer, secret: string): string {
  return `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`;
}

/** True when `signature` is the right header value for the body. */
export function verifySignature(body: string | Buffer, secret: string, signature: string): boolean {
  const expected = Buffer.from(signPayload(body, secret));
  const given = Buffer.from(signature);
  return expected.length === given.length && timingSafeEqual(expected, given);
}
