import { describe, expect, it } from 'vitest';
import { blockAttrs, blockClass, isSafeCssValue, safeUrl, styleVars } from '@folio/shared/render';

describe('safeUrl', () => {
  const ctx = { resolveLink: (href: string) => (href === 'folio:term/3' ? '/category/news/' : 'javascript:alert(1)') };

  it('passes allowed values and gives # for anything else', () => {
    expect(safeUrl('https://example.com/x', ctx)).toBe('https://example.com/x');
    expect(safeUrl(' /about/ ', ctx)).toBe('/about/');
    expect(safeUrl('javascript:alert(1)', ctx)).toBe('#');
    expect(safeUrl('data:text/html,x', ctx)).toBe('#');
    expect(safeUrl('//evil.example.com', ctx)).toBe('#');
  });

  it('resolves internal links and checks the result again', () => {
    expect(safeUrl('folio:term/3', ctx)).toBe('/category/news/');
    expect(safeUrl('folio:media/9', ctx)).toBe('#');
    expect(safeUrl('folio:term/3', null)).toBe('#');
  });
});

describe('styleVars', () => {
  it('writes enum values, numbers and var() references', () => {
    expect(styleVars({ '--fo-cols': '2fr 1fr', '--fo-gap': 'var(--fo-space-l)', 'aspect-ratio': '16/9', '--fo-n': 3 })).toBe(
      '--fo-cols:2fr 1fr;--fo-gap:var(--fo-space-l);aspect-ratio:16/9;--fo-n:3',
    );
  });

  it('drops values that could carry CSS injection', () => {
    expect(styleVars({ '--fo-x': 'red;background:url(x)' })).toBe('');
    expect(styleVars({ '--fo-x': 'url(https://example.com/x.png)' })).toBe('');
    expect(styleVars({ '--fo-x': 'expression(alert(1))' })).toBe('');
    expect(styleVars({ '--fo-x': '"}' })).toBe('');
    expect(styleVars({ 'bad prop': 'x', '--fo-y': null, '--fo-z': Number.NaN })).toBe('');
    expect(isSafeCssValue('calc(100% - var(--fo-space-m))')).toBe(true);
    expect(isSafeCssValue('image-set(x)')).toBe(false);
  });
});

describe('blockClass', () => {
  it('drops core/ and keeps the plugin id', () => {
    expect(blockClass('core/paragraph')).toBe('fo-paragraph');
    expect(blockClass('forms/form')).toBe('fo-forms-form');
  });
});

describe('blockAttrs', () => {
  const def = {
    type: 'core/paragraph',
    supports: {
      color: true,
      spacing: true,
      fontSize: true,
      width: true,
      textAlign: true,
      anchor: true,
      className: true,
      hideOn: true,
    },
  } as const;

  it('turns style attributes into classes and custom properties', () => {
    const out = blockAttrs(def, {
      color: { text: 'accent', background: '#FFAA00' },
      spacing: { padding: ['m', '0', 'm', '0'], margin: ['l', 'xs'] },
      fontSize: 'large',
      width: 'wide',
      textAlign: 'center',
      anchor: 'intro',
      className: 'card big',
      hideOn: ['mobile'],
    }).value;
    expect(out).toBe(
      ' class="fo-paragraph fo-w-wide fo-ta-center fo-fs-large fo-hide-mobile fo-has-text fo-has-bg fo-has-padding fo-has-margin card big"' +
        ' id="intro"' +
        ' style="--fo-text:var(--fo-color-accent);--fo-bg:#FFAA00;--fo-pt:var(--fo-space-m);--fo-pr:0;--fo-pb:var(--fo-space-m);--fo-pl:0;--fo-mt:var(--fo-space-l);--fo-mb:var(--fo-space-xs)"',
    );
  });

  it('reads only supported attributes and drops values that fail their checks', () => {
    const out = blockAttrs({ type: 'core/code', supports: { anchor: true } }, {
      color: { text: 'accent' },
      anchor: 'Bad Anchor"',
      className: 'x',
    }).value;
    expect(out).toBe(' class="fo-code"');
    const injected = blockAttrs(def, {
      color: { text: 'red;x:url(y)' },
      fontSize: 'x" onclick="y',
      className: 'ok" onclick="x',
      width: 'huge' as 'wide',
    }).value;
    expect(injected).toBe(' class="fo-paragraph"');
  });

  it('adds extra classes and style', () => {
    expect(blockAttrs({ type: 'core/columns' }, {}, { class: ['fo-stack-mobile'], style: { '--fo-cols': '1fr 1fr' } }).value).toBe(
      ' class="fo-columns fo-stack-mobile" style="--fo-cols:1fr 1fr"',
    );
  });
});
