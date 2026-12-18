// XSS fixtures (PLAN 14.10, 4.8) for every test that renders what a user typed: the block model's own tests and
// the core block tests. Put XSS_STRINGS into every text attribute, XSS_URLS and XSS_ESCAPED_URLS into every link
// attribute and XSS_STYLE_ATTRS into the style attributes, render, and expect xssProblems(output) to be [].
//
//   import { XSS_STRINGS, xssInline, xssProblems } from '../fixtures/xss.js';
//   for (const s of XSS_STRINGS) expect(xssProblems(render({ ...defaults, alt: s }))).toEqual([]);
import type { Inline, InlineNode } from '@folio/shared/richtext';

/** Text that must come out as text wherever a block writes it: element content and quoted attribute values. */
export const XSS_STRINGS: readonly string[] = [
  '<script>alert(1)</script>',
  '"><script>alert(1)</script>',
  "'><script>alert(1)</script>",
  '<img src=x onerror=alert(1)>',
  '<img src="x" onerror="alert(1)">',
  '" onmouseover="alert(1)',
  "' onmouseover='alert(1)",
  '<svg onload=alert(1)>',
  '<svg><script>alert(1)</script></svg>',
  '<svg><a xlink:href="javascript:alert(1)"><text x="0" y="20">x</text></a></svg>',
  '</script><script>alert(1)</script>',
  '</textarea><script>alert(1)</script>',
  '</title><script>alert(1)</script>',
  '<a href="javascript:alert(1)">x</a>',
  '<iframe src="javascript:alert(1)"></iframe>',
  '<iframe srcdoc="&lt;script&gt;alert(1)&lt;/script&gt;"></iframe>',
  '<style>body{background:url(javascript:alert(1))}</style>',
  '<math><mtext><table><mglyph><style><img src=x onerror=alert(1)>',
  '<!--<img src=x onerror=alert(1)>-->',
  '<base href="javascript:alert(1)//">',
  '<meta http-equiv="refresh" content="0;url=javascript:alert(1)">',
  '&lt;script&gt;alert(1)&lt;/script&gt;',
  '{{ 7*7 }}{% raw %}{{ constructor.constructor("alert(1)")() }}{% endraw %}',
  'javascript:alert(1)',
  '\u2028\u2029 line separators',
  'Text with "quotes", \'apostrophes\' & ampersands < and >',
];

/** Link values that must never reach an `href` or `src` as written: safeUrl gives '#' for each. */
export const XSS_URLS: readonly string[] = [
  'javascript:alert(1)',
  'JaVaScRiPt:alert(1)',
  '  javascript:alert(1)',
  'java\nscript:alert(1)',
  'java\tscript:alert(1)',
  '\u0000javascript:alert(1)',
  'javascript&colon;alert(1)',
  '&#106;avascript:alert(1)',
  'vbscript:msgbox(1)',
  'data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==',
  'data:image/svg+xml,<svg onload=alert(1)>',
  'file:///etc/passwd',
  '//home.example.net/x',
  '/\\home.example.net/x',
  '\\\\home.example.net\\x',
  'https:home.example.net',
  'http://',
  'folio:post/../../x',
  'folio:media/0',
  'tel:javascript:alert(1)',
  '"onmouseover="alert(1)',
  'x" onclick="alert(1)',
];

/** Links the link check accepts that carry quotes and brackets: they must reach the page escaped. */
export const XSS_ESCAPED_URLS: readonly string[] = [
  'https://home.example.net/?q="><script>alert(1)</script>',
  'https://home.example.net/#" onmouseover="alert(1)',
  "https://home.example.net/?q='><img src=x onerror=alert(1)>",
  '/search?s=<svg/onload=alert(1)>',
  '#"><img src=x onerror=alert(1)>',
  'mailto:someone@home.example.net?subject="><script>alert(1)</script>',
];

/** What a plugin render (or a block.render filter) returns as a plain string: it must show as text (4.7 step 4). */
export const XSS_PLUGIN_RESULT = '<img src=x onerror=alert(1)><script>alert(1)</script>';

/**
 * Style attributes (4.3) with values that try to break out of a class or a custom property. The attribute schemas
 * refuse them; a renderer that calls blockAttrs() with them anyway must drop them.
 */
export const XSS_STYLE_ATTRS: Readonly<Record<string, unknown>> = {
  color: { text: 'red;background:url(javascript:alert(1))', background: '#fff" onmouseover="alert(1)' },
  spacing: { padding: ['m;x:expression(alert(1))', 'm', 'm', 'm'], margin: ['l', '"><script>alert(1)</script>'] },
  fontSize: 'x" style="background:url(javascript:alert(1))',
  width: 'wide" onclick="alert(1)',
  textAlign: 'center;}</style><script>alert(1)</script>',
  anchor: 'x" onfocus="alert(1)" autofocus="',
  className: 'a" onclick="alert(1)',
  hideOn: ['mobile', '"><script>alert(1)</script>'],
};

function textNode(text: string, i: number): InlineNode {
  return i % 2 === 1 ? { type: 'text', text, marks: [{ type: 'bold' }, { type: 'italic' }] } : { type: 'text', text };
}

/**
 * Every XSS string as rich text, with marks, hard breaks and links to XSS_ESCAPED_URLS. It passes the rich text
 * schema (4.2), so it goes through a block's attribute check and reaches its render.
 */
export function xssInline(): Inline {
  const out: InlineNode[] = [];
  XSS_STRINGS.forEach((text, i) => {
    out.push(textNode(text, i), { type: 'hardBreak' });
  });
  for (const href of XSS_ESCAPED_URLS) {
    out.push({ type: 'text', text: href, marks: [{ type: 'link', attrs: { href, target: '_blank', rel: ['nofollow'] } }] });
  }
  out.push({ type: 'token', attrs: { name: 'core/site-title' } });
  return out;
}

/**
 * xssInline() plus links to XSS_URLS. The rich text schema refuses those links, so use this only where the value
 * reaches a renderer without the schema (renderInline itself, api.richtext.render).
 */
export function xssInlineRaw(): Inline {
  const out = xssInline();
  for (const href of XSS_URLS) out.push({ type: 'text', text: 'link', marks: [{ type: 'link', attrs: { href } }] });
  return out;
}

const NAMED: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  colon: ':',
  tab: '\t',
  newline: '\n',
  sol: '/',
  bsol: '\\',
  lpar: '(',
  rpar: ')',
};

/** Decodes character references the way a browser does in an attribute value, so `&#106;avascript:` is caught. */
function decode(s: string): string {
  return s.replace(/&(#[xX][0-9a-fA-F]+|#[0-9]+|[a-zA-Z]+);?/g, (all, ref: string) => {
    if (ref.startsWith('#x') || ref.startsWith('#X')) return String.fromCodePoint(Number.parseInt(ref.slice(2), 16) || 0xfffd);
    if (ref.startsWith('#')) return String.fromCodePoint(Number.parseInt(ref.slice(1), 10) || 0xfffd);
    return NAMED[ref.toLowerCase()] ?? all;
  });
}

const TAG = /<([a-zA-Z][a-zA-Z0-9:-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/g;
const ATTR = /([^\s"'>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
const URL_ATTRS = new Set([
  'href',
  'src',
  'action',
  'formaction',
  'poster',
  'cite',
  'background',
  'data',
  'xlink:href',
  'data-folio-embed-src',
]);
const FORBIDDEN_TAGS = new Set(['iframe', 'object', 'embed', 'applet', 'frame', 'frameset', 'base', 'meta', 'link', 'style']);
const JSON_TYPES = new Set(['application/json', 'application/ld+json']);
const BAD_CSS = /expression\s*\(|url\s*\(|javascript:|@import|behavior\s*:|-moz-binding|[<>"]/i;

function badUrl(raw: string): string | null {
  const url = decode(raw).replace(/[\u0000-\u0020\u007f-\u009f]/g, '').toLowerCase();
  if (/^(javascript|vbscript|livescript):/.test(url)) return 'script URL';
  if (url.startsWith('data:') && !/^data:image\/(png|jpeg|gif|webp|avif);/.test(url)) return 'data URL';
  if (/^(\/\/|\/\\|\\\\)/.test(url)) return 'protocol-relative URL';
  return null;
}

/**
 * Problems in rendered markup, [] when it is safe: an XSS string with < or > passed through unescaped, a
 * tag a block never writes (iframe, object, embed, base, meta, link, style; script other than JSON), JSON in a
 * script element that could close it, an event handler attribute, `srcdoc`, an attribute value that is not double
 * quoted, a script, data or protocol-relative URL in a URL attribute (after decoding character references), and
 * free CSS in a `style` attribute.
 */
export function xssProblems(markup: string): string[] {
  const problems: string[] = [];
  // Strings without < or > are harmless in element content and JSON; in an attribute the checks below catch them.
  for (const s of [...XSS_STRINGS, XSS_PLUGIN_RESULT]) {
    if (/[<>]/.test(s) && markup.includes(s)) problems.push(`passed through unescaped: ${s}`);
  }
  for (const m of markup.matchAll(/<script\b((?:[^>"']|"[^"]*"|'[^']*')*)>([\s\S]*?)(?:<\/script\s*>|$)/gi)) {
    const type = /\btype\s*=\s*"([^"]*)"/i.exec(m[1] ?? '')?.[1]?.toLowerCase() ?? '';
    if (!JSON_TYPES.has(type)) problems.push(`script element: ${m[0].slice(0, 80)}`);
    else if (/[<>]/.test(m[2] ?? '')) problems.push('a < or > inside JSON in a script element');
  }
  for (const tag of markup.matchAll(TAG)) {
    const name = (tag[1] ?? '').toLowerCase();
    if (FORBIDDEN_TAGS.has(name)) problems.push(`<${name}> element`);
    for (const a of (tag[2] ?? '').matchAll(ATTR)) {
      const attr = (a[1] ?? '').toLowerCase();
      const hasValue = a[2] !== undefined || a[3] !== undefined || a[4] !== undefined;
      const value = a[2] ?? a[3] ?? a[4] ?? '';
      if (attr.startsWith('on')) problems.push(`event handler ${attr} on <${name}>`);
      if (attr === 'srcdoc') problems.push(`srcdoc on <${name}>`);
      if (hasValue && a[2] === undefined) problems.push(`${attr} on <${name}> is not double-quoted`);
      if (URL_ATTRS.has(attr)) {
        const why = badUrl(value);
        if (why !== null) problems.push(`${why} in ${attr} on <${name}>`);
      }
      if (attr === 'srcset') {
        for (const part of decode(value).split(',')) {
          const why = badUrl(part.trim().split(/\s+/)[0] ?? '');
          if (why !== null) problems.push(`${why} in srcset on <${name}>`);
        }
      }
      if (attr === 'style' && BAD_CSS.test(decode(value))) problems.push(`free CSS in style on <${name}>`);
    }
  }
  return problems;
}
