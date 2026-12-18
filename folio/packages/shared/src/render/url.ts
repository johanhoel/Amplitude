// safeUrl (PLAN 4.6, 4.8 rule 2).
import { checkUrl } from '../util/url.js';
import type { RenderContext } from './types.js';

/**
 * Strips whitespace and control characters, checks the scheme (http, https, mailto, tel, `/` paths, `#` fragments,
 * `folio:` links), resolves `folio:` links through ctx.resolveLink and returns '#' for anything else. Without a
 * resolveLink, `folio:` links give '#'. The result still goes through html`` for escaping.
 */
export function safeUrl(href: string, ctx?: Pick<RenderContext, 'resolveLink'> | null): string {
  const checked = checkUrl(href);
  if (checked === null) return '#';
  if (checked.kind !== 'internal') return checked.url;
  if (!ctx) return '#';
  const resolved = ctx.resolveLink(checked.url);
  const again = checkUrl(resolved);
  return again === null || again.kind === 'internal' ? '#' : again.url;
}
