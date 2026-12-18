// core/html (PLAN 4.8 rule 5): trusted markup is written as stored and its inline scripts go into the CSP hashes;
// untrusted markup goes through the `post` sanitizer again, and renders nothing when no sanitizer is registered.
import { afterEach, describe, expect, it } from 'vitest';
import { inlineScriptHashes, setHtmlSanitizer } from '@folio/shared/blocks';
import { cspHash } from '@folio/shared/util';
import { renderDocument } from '@folio/shared/render';
import { block, makeCtx, render } from './ctx.js';

afterEach(() => setHtmlSanitizer(null));

describe('core/html', () => {
  it('writes trusted markup as stored and records the hash of each inline script', async () => {
    const markup = '<div id="w"></div><script>window.w = 1;</script><script src="/x.js"></script><script type="module">import "/m.js";</script>';
    const b = block('core/html', { html: markup, trusted: true, className: 'widget' });
    const ctx = makeCtx({ root: [b] });
    const out = (await renderDocument([b], ctx)).value;
    expect(out).toBe(`<div class="fo-html widget">${markup}</div>`);
    expect([...ctx.scriptHashes]).toEqual([`'${cspHash('window.w = 1;')}'`, `'${cspHash('import "/m.js";')}'`]);
    expect([...ctx.scriptHashes].every((h) => /^'sha256-[A-Za-z0-9+/=]+'$/.test(h))).toBe(true);
  });

  it('finds inline scripts only', () => {
    expect(inlineScriptHashes('<p>no script</p>')).toEqual([]);
    expect(inlineScriptHashes('<script src="/a.js"></script><SCRIPT>a()</SCRIPT>')).toEqual([`'${cspHash('a()')}'`]);
  });

  it('renders untrusted markup only through the registered sanitizer', async () => {
    const b = () => block('core/html', { html: '<p onclick="x()">Hi</p><script>alert(1)</script>', trusted: false });
    expect(await render(b())).toBe('');
    setHtmlSanitizer((h) => h.replace(/<script[\s\S]*?<\/script>/g, '').replace(/\son\w+="[^"]*"/g, ''));
    expect(await render(b())).toBe('<div class="fo-html"><p>Hi</p></div>');
    setHtmlSanitizer(() => '   ');
    expect(await render(b())).toBe('');
  });

  it('renders nothing for empty markup', async () => {
    expect(await render(block('core/html', { html: '  ', trusted: true }))).toBe('');
  });
});
