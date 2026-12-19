import { describe, expect, it } from 'vitest';
import {
  EMPTY,
  SafeHtml,
  attrs,
  classes,
  escapeAttr,
  escapeHtml,
  html,
  isSafeHtml,
  joinHtml,
  jsonScript,
  toSafeHtml,
  trustedHtml,
} from '@folio/shared/render';

describe('escapeHtml', () => {
  it('escapes the five characters', () => {
    expect(escapeHtml(`<a href="x" title='y'>&</a>`)).toBe('&lt;a href=&quot;x&quot; title=&#39;y&#39;&gt;&amp;&lt;/a&gt;');
    expect(escapeAttr('" onmouseover="x')).toBe('&quot; onmouseover=&quot;x');
  });
});

describe('html``', () => {
  it('escapes text values', () => {
    const name = '<script>alert(1)</script>';
    expect(html`<p>${name}</p>`.toString()).toBe('<p>&lt;script&gt;alert(1)&lt;/script&gt;</p>');
  });

  it('escapes attribute values so they cannot close the quote', () => {
    const title = '" onload="alert(1)';
    const href = "x' onclick='y";
    expect(html`<a title="${title}" href="${href}">x</a>`.value).toBe(
      '<a title="&quot; onload=&quot;alert(1)" href="x&#39; onclick=&#39;y">x</a>',
    );
  });

  it('passes SafeHtml, joins arrays and drops null, undefined and false', () => {
    const inner = html`<b>${'a&b'}</b>`;
    const items = ['x', html`<i>y</i>`, 3];
    expect(html`<p>${inner}${items}${null}${undefined}${false}${0}</p>`.value).toBe('<p><b>a&amp;b</b>x<i>y</i>30</p>');
  });

  it('refuses values in unquoted attributes', () => {
    const v = 'x onload=alert(1)';
    expect(() => html`<div class=${v}></div>`).toThrow(/double-quoted/);
    expect(() => html`<div class= ${v}></div>`).toThrow();
  });

  it('nested templates escape once', () => {
    const inner = html`<span>${'<'}</span>`;
    expect(html`<div>${inner}</div>`.value).toBe('<div><span>&lt;</span></div>');
  });
});

describe('SafeHtml', () => {
  it('is branded across module copies', () => {
    const fake = { [Symbol.for('folio.SafeHtml')]: true, value: '<b>ok</b>' };
    expect(isSafeHtml(fake)).toBe(true);
    expect(isSafeHtml({ value: '<b>' })).toBe(false);
    expect(isSafeHtml('<b>')).toBe(false);
    expect(isSafeHtml(EMPTY)).toBe(true);
    expect(html`${fake as unknown as SafeHtml}`.value).toBe('<b>ok</b>');
  });

  it('cannot be built from a string by plugins without trustedHtml', () => {
    expect(toSafeHtml('<b>x</b>').value).toBe('&lt;b&gt;x&lt;/b&gt;');
    expect(toSafeHtml(null)).toBe(EMPTY);
    expect(trustedHtml('<b>x</b>', 'sanitized').value).toBe('<b>x</b>');
    expect(String(trustedHtml('<i>', 'core-template'))).toBe('<i>');
  });
});

describe('attrs()', () => {
  it('writes quoted, escaped values and bare booleans', () => {
    expect(attrs({ href: '/a?b=1&c="2"', hidden: true, disabled: false, title: null, width: 640 }).value).toBe(
      ' href="/a?b=1&amp;c=&quot;2&quot;" hidden width="640"',
    );
  });

  it('refuses event handlers and malformed names', () => {
    expect(() => attrs({ onclick: 'x' })).toThrow();
    expect(() => attrs({ 'a b': 'x' })).toThrow();
    expect(() => attrs({ '"x': 'y' })).toThrow();
  });
});

describe('helpers', () => {
  it('classes drops falsy entries', () => {
    expect(classes('fo-a', false, null, undefined, '', 'fo-b', 0)).toBe('fo-a fo-b');
  });

  it('joinHtml escapes strings and keeps SafeHtml', () => {
    expect(joinHtml(['<', html`<br>`], ' ').value).toBe('&lt; <br>');
  });

  it('jsonScript cannot close a script element', () => {
    const out = jsonScript({ a: '</script><script>alert(1)</script>', b: 'x\u2028y&' }).value;
    expect(out).not.toContain('<');
    expect(out).not.toContain('>');
    expect(out).toContain('\\u003c/script\\u003e');
    expect(out).toContain('\\u2028');
    expect(out).toContain('\\u0026');
    expect(JSON.parse(out)).toEqual({ a: '</script><script>alert(1)</script>', b: 'x\u2028y&' });
  });
});
