// SafeHtml and the html`` tag (PLAN 4.7, 4.8 and D5). Every renderer builds markup with html``; strings are
// escaped unless they are already SafeHtml, so a plain string a plugin returns shows as text, never as markup.

const BRAND = Symbol.for('folio.SafeHtml');

let make!: (value: string) => SafeHtml;

/** Markup that is safe to write as is. Constructed only by the factories of this module. */
export class SafeHtml {
  readonly [BRAND] = true;
  private constructor(readonly value: string) {}
  static {
    make = (value: string): SafeHtml => new SafeHtml(value);
  }
  toString(): string {
    return this.value;
  }
}

/** Brand check that works across copies of this module (a plugin bundling its own @folio/shared). */
export function isSafeHtml(x: unknown): x is SafeHtml {
  return (
    typeof x === 'object' &&
    x !== null &&
    (x as Record<symbol, unknown>)[BRAND] === true &&
    typeof (x as { value?: unknown }).value === 'string'
  );
}

export type Interp = SafeHtml | string | number | boolean | null | undefined | Interp[];

const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

/** Escapes & < > " and ' for text and double-quoted attribute values. */
export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ESCAPES[c] ?? c);
}

/** Escapes an attribute value. The same five characters as escapeHtml, since every attribute is double-quoted. */
export function escapeAttr(s: string): string {
  return escapeHtml(s);
}

function interp(v: Interp): string {
  if (v === null || v === undefined || v === false) return '';
  if (Array.isArray(v)) return v.map(interp).join('');
  if (isSafeHtml(v)) return v.value;
  return escapeHtml(String(v));
}

// An interpolation right after `=` would be an unquoted attribute value (4.8 rule 1).
const UNQUOTED_ATTR = /=\s*$/;

/**
 * Tagged template for markup. Strings and numbers are escaped; null, undefined and false give ''; arrays are
 * joined; SafeHtml passes unchanged. Throws when a value would land in an unquoted attribute.
 */
export function html(strings: TemplateStringsArray, ...values: Interp[]): SafeHtml {
  let out = strings[0] ?? '';
  for (let i = 0; i < values.length; i++) {
    if (UNQUOTED_ATTR.test(strings[i] ?? '')) {
      throw new Error('html``: attribute values must be double-quoted');
    }
    out += interp(values[i]) + (strings[i + 1] ?? '');
  }
  return make(out);
}

/** The empty markup. */
export const EMPTY: SafeHtml = make('');

/** Joins markup, escaping anything that is not SafeHtml. */
export function joinHtml(parts: readonly Interp[], separator = ''): SafeHtml {
  return make(parts.map(interp).filter((s) => s !== '').join(separator));
}

/** Escapes text into SafeHtml. */
export function text(s: string): SafeHtml {
  return make(escapeHtml(s));
}

/** Escapes anything that is not SafeHtml already: the rule for a plugin render that returned a string (4.7). */
export function toSafeHtml(x: unknown): SafeHtml {
  if (isSafeHtml(x)) return x;
  if (x === null || x === undefined || x === false) return EMPTY;
  return make(escapeHtml(String(x)));
}

/**
 * Markup written as is. Only three callers exist: a trusted `core/html` block (4.8), sanitize-html output, and
 * core templates. `scripts/check-plugins.mjs` fails a bundled plugin that imports it.
 */
export function trustedHtml(s: string, why: 'trusted-html-block' | 'sanitized' | 'core-template'): SafeHtml {
  void why;
  return make(s);
}

const ATTR_NAME = /^[a-zA-Z_:][a-zA-Z0-9_:.-]*$/;

/**
 * Attributes from an object, each with a leading space: ` name="value"`. true writes the bare name; false, null
 * and undefined leave the attribute out. Event handler attributes (`on...`) and malformed names throw.
 */
export function attrs(a: Record<string, string | number | boolean | null | undefined>): SafeHtml {
  let out = '';
  for (const [name, value] of Object.entries(a)) {
    if (!ATTR_NAME.test(name) || /^on/i.test(name)) throw new Error(`attrs(): attribute name not allowed: ${name}`);
    if (value === null || value === undefined || value === false) continue;
    out += value === true ? ` ${name}` : ` ${name}="${escapeHtml(String(value))}"`;
  }
  return make(out);
}

/** Class names joined by spaces; falsy entries are dropped. Use the result inside a quoted class attribute. */
export function classes(...names: Array<string | false | null | undefined | 0>): string {
  return names.filter((n): n is string => typeof n === 'string' && n !== '').join(' ');
}

/**
 * JSON for a `<script type="application/json">` or JSON-LD element (PLAN 14.2, 8.3): `<`, `>`, `&`, U+2028 and
 * U+2029 are written as \u escapes, so the text can never close the element.
 */
export function jsonScript(value: unknown): SafeHtml {
  const json = JSON.stringify(value) ?? 'null';
  return make(
    json.replace(/[<>&\u2028\u2029]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`),
  );
}
