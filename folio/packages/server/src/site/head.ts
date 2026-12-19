// Head items (PLAN 8.3 step 6, 9.9, 14.6): core's items in key order, the items blocks add, the `site.head` filter,
// then the markup. Inline scripts are hashed into the page CSP; JSON-LD goes through the json_script rules.
import { createHash } from 'node:crypto';
import { inlineScriptHashes } from '@folio/shared/blocks';
import { attrs, html, isSafeHtml, joinHtml, jsonScript, trustedHtml, type HeadItem, type SafeHtml } from '@folio/shared/render';

const ATTR_NAME_RE = /^[a-z][a-z0-9:_-]{0,40}$/i;
const SCRIPT_ATTRS = new Set(['async', 'defer', 'type', 'crossorigin', 'integrity', 'referrerpolicy', 'nomodule', 'id']);

/** The CSP source of an inline script, quoted for script-src. */
export function scriptHash(text: string): string {
  return `'sha256-${createHash('sha256').update(text, 'utf8').digest('base64')}'`;
}

function cleanAttrs(a: Record<string, string> | undefined, allowed?: Set<string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(a ?? {})) {
    if (!ATTR_NAME_RE.test(k) || /^on/i.test(k) || typeof v !== 'string') continue;
    if (allowed && !allowed.has(k.toLowerCase())) continue;
    out[k] = v;
  }
  return out;
}

/** An inline script's text with `</script` and `<!--` broken up, so it cannot end the element early. */
function scriptText(s: string): string {
  return s.replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '<\\!--');
}

/** The items in order with later items replacing earlier ones of the same key (8.3: plugins replace by key). */
export function dedupeHeadItems(items: readonly HeadItem[]): HeadItem[] {
  const order: string[] = [];
  const byKey = new Map<string, HeadItem>();
  for (const item of items) {
    if (!item || typeof item.key !== 'string') continue;
    if (!byKey.has(item.key)) order.push(item.key);
    byKey.set(item.key, item);
  }
  return order.map((k) => byKey.get(k)).filter((i): i is HeadItem => i !== undefined);
}

export interface HeadOutput {
  html: SafeHtml;
  /** Quoted `'sha256-...'` sources for the CSP. */
  hashes: string[];
}

/**
 * The markup of head items. `consent` on a script is ignored while no consent manager is registered (9.9), and
 * none can register before plugins arrive.
 */
export function renderHeadItems(items: readonly HeadItem[]): HeadOutput {
  const hashes: string[] = [];
  const out: SafeHtml[] = [];
  for (const item of dedupeHeadItems(items)) {
    switch (item.tag) {
      case 'title':
        out.push(html`<title>${item.text}</title>`);
        break;
      case 'meta':
        out.push(html`<meta${attrs(cleanAttrs(item.attrs))}>`);
        break;
      case 'link':
        out.push(html`<link${attrs(cleanAttrs(item.attrs))}>`);
        break;
      case 'style':
        out.push(html`<link rel="stylesheet" href="${item.href}">`);
        break;
      case 'script': {
        const extra = cleanAttrs(item.attrs, SCRIPT_ATTRS);
        if (item.json !== undefined) {
          out.push(html`<script type="application/ld+json"${attrs({ id: extra['id'] ?? null })}>${jsonScript(item.json)}</script>`);
        } else if (typeof item.src === 'string' && item.src !== '') {
          out.push(html`<script${attrs({ src: item.src, ...extra })}></script>`);
        } else if (typeof item.inline === 'string') {
          const text = scriptText(item.inline);
          hashes.push(scriptHash(text));
          out.push(html`<script${attrs(extra)}>${trustedHtml(text, 'core-template')}</script>`);
        }
        break;
      }
      case 'html':
        if (isSafeHtml(item.html)) {
          hashes.push(...inlineScriptHashes(item.html.toString()));
          out.push(item.html);
        }
        break;
    }
  }
  return { html: joinHtml(out, '\n'), hashes };
}

/** Joins the SafeHtml a filter returned (site.body_open, site.footer) and hashes its inline scripts. */
export function joinTrusted(parts: readonly unknown[]): HeadOutput {
  const list = parts.filter(isSafeHtml);
  const hashes = list.flatMap((p) => inlineScriptHashes(p.toString()));
  return { html: joinHtml(list, '\n'), hashes };
}
