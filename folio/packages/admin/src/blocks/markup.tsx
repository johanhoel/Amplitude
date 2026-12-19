// Markup the shared renderer wrote, as React elements (PLAN 12.6). Site blocks and social links render on the
// client with their own render(); their inner markup goes through the DOM parser of an inert <template> and comes
// back as React elements, so nothing is written with innerHTML on the canvas.
import { createElement, type ReactNode } from 'react';
import { parseStyle } from './common';

/** Attributes whose React prop has another name. */
const PROP_NAMES: Readonly<Record<string, string>> = {
  class: 'className',
  for: 'htmlFor',
  tabindex: 'tabIndex',
  hreflang: 'hrefLang',
  srcset: 'srcSet',
  fetchpriority: 'fetchPriority',
  crossorigin: 'crossOrigin',
  datetime: 'dateTime',
  readonly: 'readOnly',
  maxlength: 'maxLength',
  minlength: 'minLength',
  autocomplete: 'autoComplete',
  enterkeyhint: 'enterKeyHint',
  inputmode: 'inputMode',
  referrerpolicy: 'referrerPolicy',
  playsinline: 'playsInline',
  autoplay: 'autoPlay',
  colspan: 'colSpan',
  rowspan: 'rowSpan',
  spellcheck: 'spellCheck',
  novalidate: 'noValidate',
  accesskey: 'accessKey',
  enctype: 'encType',
  'xlink:href': 'xlinkHref',
};

/** Attributes that are on or off. */
const BOOLEANS = new Set(['inert', 'hidden', 'open', 'disabled', 'required', 'multiple', 'novalidate', 'readonly', 'autoplay', 'controls', 'loop', 'muted', 'playsinline', 'download']);

const SVG_NS = 'http://www.w3.org/2000/svg';

function propName(name: string, svg: boolean): string {
  const mapped = PROP_NAMES[name];
  if (mapped !== undefined) return mapped;
  if (svg && name.includes('-') && !name.startsWith('aria-') && !name.startsWith('data-')) {
    return name.replace(/-([a-z])/g, (_m, c: string) => c.toUpperCase());
  }
  return name;
}

function propsOf(el: Element, key: number): Record<string, unknown> {
  const svg = el.namespaceURI === SVG_NS;
  const tag = el.localName;
  const props: Record<string, unknown> = { key };
  for (const attr of Array.from(el.attributes)) {
    const name = attr.name;
    if (name.startsWith('on')) continue;
    if (name === 'style') {
      props['style'] = parseStyle(attr.value);
      continue;
    }
    if ((name === 'value' || name === 'checked') && (tag === 'input' || tag === 'textarea' || tag === 'select')) {
      props[name === 'value' ? 'defaultValue' : 'defaultChecked'] = name === 'value' ? attr.value : true;
      continue;
    }
    props[propName(name, svg)] = BOOLEANS.has(name) && attr.value === '' ? true : attr.value;
  }
  return props;
}

function convert(node: Node, key: number): ReactNode {
  if (node.nodeType === Node.TEXT_NODE) return node.textContent;
  if (node.nodeType !== Node.ELEMENT_NODE) return null;
  const el = node as Element;
  const tag = el.namespaceURI === SVG_NS ? el.localName : el.localName.toLowerCase();
  if (tag === 'script' || tag === 'style') return null;
  const children = Array.from(el.childNodes).map(convert).filter((c) => c !== null);
  return children.length === 0 ? createElement(tag, propsOf(el, key)) : createElement(tag, propsOf(el, key), ...children);
}

/** HTML markup as React elements. Scripts, styles and event handler attributes are left out. */
export function markupToReact(markup: string): ReactNode[] {
  const template = document.createElement('template');
  template.innerHTML = markup;
  return Array.from(template.content.childNodes).map(convert).filter((c) => c !== null);
}
