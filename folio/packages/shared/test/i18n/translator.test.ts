import { describe, expect, it, vi } from 'vitest';
import { createTranslator, fallbackLanguages, resolveCatalog, type DomainCatalogs } from '@folio/shared/i18n';

const NBSP = '\u00a0';

const admin: DomainCatalogs = {
  shipped: {
    en: {
      'content.pages.title': 'Pages',
      'content.pages.count': { one: '{count} page', other: '{count} pages' },
      'editor.saved_at': 'Saved {time}',
      'shell.only_english': 'Only in English',
      'shell.greeting': 'Hello {name}, you have {count} new comments',
    },
    sv: {
      'content.pages.title': 'Sidor',
      'content.pages.count': { one: '{count} sida', other: '{count} sidor' },
      'editor.saved_at': 'Sparat {time}',
    },
  },
};

const noop = (): void => {};

describe('createTranslator lookup', () => {
  it('reads the requested language', () => {
    const t = createTranslator({ catalogs: admin, lang: 'sv', locale: 'sv-SE', onMissing: noop });
    expect(t('content.pages.title')).toBe('Sidor');
  });

  it('falls back from Swedish to English', () => {
    const t = createTranslator({ catalogs: admin, lang: 'sv', locale: 'sv-SE', onMissing: noop });
    expect(t('shell.only_english')).toBe('Only in English');
  });

  it('lets an override beat the shipped text, and a reset brings the shipped text back', () => {
    const withOverride: DomainCatalogs = { ...admin, overrides: { sv: { 'content.pages.title': 'Våra sidor' } } };
    const t = createTranslator({ catalogs: withOverride, lang: 'sv', locale: 'sv-SE', onMissing: noop });
    expect(t('content.pages.title')).toBe('Våra sidor');
    const reset = createTranslator({ catalogs: { ...admin, overrides: { sv: {} } }, lang: 'sv', locale: 'sv-SE', onMissing: noop });
    expect(reset('content.pages.title')).toBe('Sidor');
  });

  it('applies an override only to its own language', () => {
    const withOverride: DomainCatalogs = { ...admin, overrides: { sv: { 'content.pages.title': 'Våra sidor' } } };
    const t = createTranslator({ catalogs: withOverride, lang: 'en', locale: 'en-GB', onMissing: noop });
    expect(t('content.pages.title')).toBe('Pages');
  });

  it('goes through the base language: pt-br to pt to English', () => {
    const catalogs: DomainCatalogs = {
      shipped: {
        en: { a: 'A in English', b: 'B in English', c: 'C in English' },
        pt: { a: 'A em português', b: 'B em português' },
        'pt-br': { a: 'A no Brasil' },
      },
    };
    const t = createTranslator({ catalogs, lang: 'pt-br', locale: 'pt-BR', onMissing: noop });
    expect([t('a'), t('b'), t('c')]).toEqual(['A no Brasil', 'B em português', 'C in English']);
  });

  it('returns the key itself and reports it once per key', () => {
    const onMissing = vi.fn();
    const t = createTranslator({ catalogs: admin, lang: 'sv', locale: 'sv-SE', onMissing });
    expect(t('shell.nowhere')).toBe('shell.nowhere');
    expect(t('shell.nowhere')).toBe('shell.nowhere');
    const again = createTranslator({ catalogs: admin, lang: 'fi', locale: 'fi-FI', onMissing });
    expect(again('shell.nowhere')).toBe('shell.nowhere');
    expect(again('shell.elsewhere')).toBe('shell.elsewhere');
    expect(onMissing.mock.calls).toEqual([
      ['shell.nowhere', 'sv'],
      ['shell.elsewhere', 'fi'],
    ]);
  });

  it('warns on the console by default', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const t = createTranslator({ catalogs: admin, lang: 'en', locale: 'en-GB' });
    t('shell.default_warning_key');
    t('shell.default_warning_key');
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]?.[0]).toContain('shell.default_warning_key');
    warn.mockRestore();
  });

  it('does not read inherited object properties as keys', () => {
    const t = createTranslator({ catalogs: admin, lang: 'en', locale: 'en-GB', onMissing: noop });
    expect(t('__proto__')).toBe('__proto__');
    expect(t('constructor')).toBe('constructor');
    expect(t('toString')).toBe('toString');
  });

  it('skips values that are neither text nor a plural message', () => {
    const catalogs = {
      shipped: {
        en: { k: 'English' },
        sv: { k: 42, p: { few: 'no other' } },
      },
    } as unknown as DomainCatalogs;
    const t = createTranslator({ catalogs, lang: 'sv', locale: 'sv-SE', onMissing: noop });
    expect(t('k')).toBe('English');
    expect(t('p')).toBe('p');
  });

  it('shows text after = as written, without the =', () => {
    const t = createTranslator({ catalogs: admin, lang: 'sv', locale: 'sv-SE', onMissing: noop });
    expect(t('=Client name')).toBe('Client name');
    expect(t('={count} as typed', { count: 3 })).toBe('{count} as typed');
  });
});

describe('createTranslator domain chain', () => {
  const child: DomainCatalogs = { shipped: { en: { 'nav.label': 'Child menu' }, sv: {} } };
  const parent: DomainCatalogs = {
    shipped: {
      en: { 'nav.label': 'Parent menu', 'parent.only': 'From the parent' },
      sv: { 'nav.label': 'Förälderns meny', 'parent.only': 'Från föräldern' },
    },
  };
  const site: DomainCatalogs = { shipped: { en: { read_more: 'Read more' }, sv: { read_more: 'Läs mer' } } };

  it('looks up theme, parent theme, then site', () => {
    const t = createTranslator({ catalogs: [child, parent, site], lang: 'sv', locale: 'sv-SE', onMissing: noop });
    expect(t('parent.only')).toBe('Från föräldern');
    expect(t('read_more')).toBe('Läs mer');
  });

  it('keeps a key with the first domain that has it, in any language of the chain', () => {
    const t = createTranslator({ catalogs: [child, parent, site], lang: 'sv', locale: 'sv-SE', onMissing: noop });
    expect(t('nav.label')).toBe('Child menu');
  });
});

describe('createTranslator interpolation', () => {
  it('fills placeholders and formats numbers for the locale', () => {
    const t = createTranslator({ catalogs: admin, lang: 'en', locale: 'sv-SE', onMissing: noop });
    expect(t('shell.greeting', { name: 'Anna', count: 1234 })).toBe(`Hello Anna, you have 1${NBSP}234 new comments`);
  });

  it('leaves a placeholder without a value as written', () => {
    const t = createTranslator({ catalogs: admin, lang: 'sv', locale: 'sv-SE', onMissing: noop });
    expect(t('editor.saved_at')).toBe('Sparat {time}');
    expect(t('editor.saved_at', {})).toBe('Sparat {time}');
    expect(t('editor.saved_at', { time: '14:05' })).toBe('Sparat 14:05');
  });

  it('inserts strings as they are: escaping is the renderer’s job', () => {
    const t = createTranslator({ catalogs: admin, lang: 'sv', locale: 'sv-SE', onMissing: noop });
    expect(t('editor.saved_at', { time: '<b>' })).toBe('Sparat <b>');
  });
});

describe('createTranslator plurals', () => {
  it('picks the category of the count', () => {
    const t = createTranslator({ catalogs: admin, lang: 'sv', locale: 'sv-SE', onMissing: noop });
    expect(t('content.pages.count', { count: 1 })).toBe('1 sida');
    expect(t('content.pages.count', { count: 2 })).toBe('2 sidor');
    expect(t('content.pages.count', { count: 0 })).toBe('0 sidor');
    expect(t('content.pages.count', { count: 1500 })).toBe(`1${NBSP}500 sidor`);
  });

  it('uses other without a count, or with one that is not a number', () => {
    const t = createTranslator({ catalogs: admin, lang: 'sv', locale: 'sv-SE', onMissing: noop });
    expect(t('content.pages.count')).toBe('{count} sidor');
    expect(t('content.pages.count', { count: 'many' })).toBe('many sidor');
    expect(t('content.pages.count', { count: '1' })).toBe('1 sida');
  });

  it('falls back to other when the selected category is missing', () => {
    const catalogs: DomainCatalogs = { shipped: { en: { n: { other: '{count} things' } } } };
    const t = createTranslator({ catalogs, lang: 'en', locale: 'en-GB', onMissing: noop });
    expect(t('n', { count: 1 })).toBe('1 things');
  });
});

describe('fallbackLanguages and resolveCatalog', () => {
  it('lists the language, its base language and English once each', () => {
    expect(fallbackLanguages('sv')).toEqual(['sv', 'en']);
    expect(fallbackLanguages('pt-br')).toEqual(['pt-br', 'pt', 'en']);
    expect(fallbackLanguages('en')).toEqual(['en']);
    expect(fallbackLanguages('en-us')).toEqual(['en-us', 'en']);
  });

  it('merges the layers of one domain, first layer winning', () => {
    const catalogs: DomainCatalogs = {
      shipped: { en: { a: 'A', b: 'B', c: 'C' }, sv: { a: 'Ä', b: 'Bä' } },
      overrides: { sv: { b: 'Bö' }, en: { c: 'C edited' } },
    };
    const merged = resolveCatalog(catalogs, 'sv');
    expect({ ...merged }).toEqual({ a: 'Ä', b: 'Bö', c: 'C edited' });
    expect(JSON.parse(JSON.stringify(merged))).toEqual({ a: 'Ä', b: 'Bö', c: 'C edited' });
  });

  it('gives the same text as t() for every key', () => {
    const merged = resolveCatalog(admin, 'sv');
    const fromBundle = createTranslator({ catalogs: { shipped: { sv: merged } }, lang: 'sv', locale: 'sv-SE', onMissing: noop });
    const direct = createTranslator({ catalogs: admin, lang: 'sv', locale: 'sv-SE', onMissing: noop });
    for (const key of Object.keys(admin.shipped['en'] ?? {})) {
      expect(fromBundle(key, { count: 2, name: 'Ola', time: 'nu' })).toBe(direct(key, { count: 2, name: 'Ola', time: 'nu' }));
    }
  });
});
