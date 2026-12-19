// What the visitor of a request consented to (PLAN 9.9, 3.5), for consent-tagged scripts and embeds when a consent
// manager (the cookie-consent plugin) is registered. W10 builds it in P3. Until then no consent manager can
// register, so the phase 0 stub answers that nothing was consented to.
import type { Request } from 'express';

export function consentState(_req: Request): { statistics: boolean; marketing: boolean } {
  return { statistics: false, marketing: false };
}
