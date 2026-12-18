// Link values (PLAN 4.6 and 14.2). The renderer's safeUrl (@folio/shared/render) and the save pipeline's link check
// both call checkUrl, so a link the save accepts is a link the renderer writes.

/** What kind of link a value is. `internal` is a `folio:` link that the renderer resolves through ctx.resolveLink. */
export type UrlKind = 'http' | 'mailto' | 'tel' | 'path' | 'fragment' | 'internal';

export interface CheckedUrl {
  kind: UrlKind;
  /** The value with control characters and line breaks removed and the ends trimmed. */
  url: string;
}

/** A parsed `folio:` link: `folio:post/<translation group>`, `folio:term/<id>` or `folio:media/<id>`. */
export type InternalLink =
  | { kind: 'post'; group: string; fragment: string }
  | { kind: 'term'; id: number; fragment: string }
  | { kind: 'media'; id: number; fragment: string };

// C0 controls, DEL and C1 controls. Tabs and line breaks are among them, so `java\nscript:` cannot slip through.
const CONTROL_CHARS = /[\u0000-\u001f\u007f-\u009f]/g;
const SCHEME = /^([a-zA-Z][a-zA-Z0-9+.-]*):/;
const INTERNAL =
  /^folio:(?:post\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})|(term|media)\/([1-9][0-9]{0,14}))(#[A-Za-z0-9_-]{1,64})?$/;

/** Removes control characters and line breaks anywhere, then trims spaces at both ends. */
export function cleanUrl(href: string): string {
  return href.replace(CONTROL_CHARS, '').trim();
}

/**
 * Checks a link value against PLAN 4.6: `http:` and `https:` URLs with a host, `mailto:`, `tel:`, a path that starts
 * with `/` (not `//` or `/\`), a fragment `#...`, or a `folio:` internal link. Returns null for anything else.
 */
export function checkUrl(href: string): CheckedUrl | null {
  const url = cleanUrl(href);
  if (url === '' || url.length > 2048) return null;
  if (url.startsWith('#')) return { kind: 'fragment', url };
  if (url.startsWith('/')) {
    const second = url.charAt(1);
    if (second === '/' || second === '\\') return null;
    return { kind: 'path', url };
  }
  const scheme = SCHEME.exec(url)?.[1]?.toLowerCase();
  if (scheme === undefined) return null;
  switch (scheme) {
    case 'http':
    case 'https': {
      let parsed: URL;
      try {
        parsed = new URL(url);
      } catch {
        return null;
      }
      if (parsed.hostname === '' || !/^[a-zA-Z]+:\/\//.test(url)) return null;
      return { kind: 'http', url };
    }
    case 'mailto':
      return url.length > 'mailto:'.length ? { kind: 'mailto', url } : null;
    case 'tel':
      return /^tel:\+?[0-9 ().\-/]{1,32}$/i.test(url) ? { kind: 'tel', url } : null;
    case 'folio':
      return parseInternalLink(url) === null ? null : { kind: 'internal', url };
    default:
      return null;
  }
}

/** True when checkUrl accepts the value. */
export function isAllowedUrl(href: string): boolean {
  return checkUrl(href) !== null;
}

/** Parses a `folio:` link. Returns null when the value is not one of the three forms of PLAN 4.6. */
export function parseInternalLink(href: string): InternalLink | null {
  const m = INTERNAL.exec(cleanUrl(href));
  if (m === null) return null;
  const fragment = m[4] ?? '';
  if (m[1] !== undefined) return { kind: 'post', group: m[1], fragment };
  const id = Number(m[3]);
  return m[2] === 'term' ? { kind: 'term', id, fragment } : { kind: 'media', id, fragment };
}
