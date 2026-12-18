// In-memory rate limits (PLAN 7.6) for the limits that do not live in login_throttle: register and lost password,
// token lookup, invites, privacy pages, translate, text actions, Update now and plugin public routes.
import { HttpError } from '../runtime/errors.js';

export interface RateLimitRule {
  windowMs: number;
  max: number;
}

interface Bucket {
  start: number;
  count: number;
}

/** A fixed-window counter per key. */
export class RateLimiter {
  private readonly buckets = new Map<string, Bucket>();
  readonly rule: RateLimitRule;

  constructor(rule: RateLimitRule) {
    this.rule = rule;
  }

  /** Counts a hit; returns the seconds to wait when the key is over its limit, else 0. */
  hit(key: string, now = Date.now()): number {
    if (this.buckets.size > 10_000) this.prune(now);
    let b = this.buckets.get(key);
    if (!b || now - b.start >= this.rule.windowMs) {
      b = { start: now, count: 0 };
      this.buckets.set(key, b);
    }
    b.count++;
    if (b.count <= this.rule.max) return 0;
    return Math.max(1, Math.ceil((b.start + this.rule.windowMs - now) / 1000));
  }

  /** Throws 429 `rate_limited` with Retry-After when the key is over its limit. */
  check(key: string, now = Date.now()): void {
    const wait = this.hit(key, now);
    if (wait > 0) throw new HttpError(429, 'rate_limited', undefined, { seconds: wait }, { headers: { 'Retry-After': String(wait) } });
  }

  reset(): void {
    this.buckets.clear();
  }

  private prune(now: number): void {
    for (const [key, b] of this.buckets) if (now - b.start >= this.rule.windowMs) this.buckets.delete(key);
  }
}

export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
