import { describe, expect, it } from 'vitest';
import { X_DEFAULT, hreflang, matchAcceptLanguage } from '@folio/shared/lang';

describe('hreflang', () => {
  it('writes codes in the usual BCP 47 case', () => {
    expect(hreflang('sv')).toBe('sv');
    expect(hreflang('pt-br')).toBe('pt-BR');
    expect(hreflang('zh-hant')).toBe('zh-Hant');
    expect(hreflang('es-419')).toBe('es-419');
  });

  it('names the default alternate', () => {
    expect(X_DEFAULT).toBe('x-default');
  });
});

describe('matchAcceptLanguage', () => {
  const shipped = ['en', 'sv', 'nb', 'da', 'fi'];

  it('takes the first available language by q value', () => {
    expect(matchAcceptLanguage('sv-SE,sv;q=0.9,en-US;q=0.8,en;q=0.7', shipped)).toBe('sv');
    expect(matchAcceptLanguage('de-DE,de;q=0.9,fi;q=0.5,en;q=0.7', shipped)).toBe('en');
    expect(matchAcceptLanguage('nb;q=0.5, da', shipped)).toBe('da');
  });

  it('matches by base language both ways', () => {
    expect(matchAcceptLanguage('nb-NO', shipped)).toBe('nb');
    expect(matchAcceptLanguage('pt', ['en', 'pt-br'])).toBe('pt-br');
    expect(matchAcceptLanguage('pt-PT', ['en', 'pt-br'])).toBe('pt-br');
  });

  it('gives null when nothing matches', () => {
    expect(matchAcceptLanguage('de-DE,de;q=0.9', shipped)).toBeNull();
    expect(matchAcceptLanguage('*', shipped)).toBeNull();
    expect(matchAcceptLanguage('sv;q=0', shipped)).toBeNull();
    expect(matchAcceptLanguage('', shipped)).toBeNull();
    expect(matchAcceptLanguage(undefined, shipped)).toBeNull();
    expect(matchAcceptLanguage('<script>,;;', shipped)).toBeNull();
  });
});
