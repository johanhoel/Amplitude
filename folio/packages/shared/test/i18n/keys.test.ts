import { describe, expect, it } from 'vitest';
import {
  ADMIN_AREAS, SHIPPED_LANGUAGES, SOURCE_LANGUAGE, areaOfKey, interpolate, isLiteral, missingPlaceholders,
  parseDomain, placeholders, pluginDomain, pluginDomains, serverErrorKey, templatesGroupOf, themeDomain, themeDomains,
  validationKey,
} from '@folio/shared/i18n';

describe('languages and areas', () => {
  it('ships five languages with English as the source', () => {
    expect(SHIPPED_LANGUAGES).toEqual(['en', 'sv', 'nb', 'da', 'fi']);
    expect(SOURCE_LANGUAGE).toBe('en');
  });

  it('has the sixteen admin areas of PLAN 3.3', () => {
    expect(ADMIN_AREAS).toHaveLength(16);
    expect(areaOfKey('editor.toolbar.bold')).toBe('editor');
    expect(areaOfKey('server.errors.not_found')).toBe('server');
    expect(areaOfKey('read_more')).toBeNull();
    expect(areaOfKey('nowhere.key')).toBeNull();
  });
});

describe('domains', () => {
  it('names theme and plugin domains', () => {
    expect(themeDomain('journal')).toBe('theme.journal');
    expect(pluginDomain('forms')).toBe('plugin.forms');
  });

  it('parses domain names', () => {
    expect(parseDomain('admin')).toEqual({ kind: 'admin' });
    expect(parseDomain('templates')).toEqual({ kind: 'templates' });
    expect(parseDomain('theme.base')).toEqual({ kind: 'theme', id: 'base' });
    expect(parseDomain('plugin.cookie-consent')).toEqual({ kind: 'plugin', id: 'cookie-consent' });
    expect(parseDomain('theme.')).toBeNull();
    expect(parseDomain('widgets')).toBeNull();
    expect(parseDomain('plugin.Forms')).toBeNull();
  });

  it('gives the lookup chains of themes and plugins', () => {
    expect(themeDomains('journal', 'base')).toEqual(['theme.journal', 'theme.base', 'site']);
    expect(themeDomains('base')).toEqual(['theme.base', 'site']);
    expect(themeDomains('base', null)).toEqual(['theme.base', 'site']);
    expect(pluginDomains('forms')).toEqual(['plugin.forms', 'site']);
  });
});

describe('key names', () => {
  it('builds the server message keys', () => {
    expect(serverErrorKey('validation_failed')).toBe('server.errors.validation_failed');
    expect(validationKey('too_small')).toBe('server.validation.too_small');
  });

  it('maps templates keys to their file group', () => {
    expect(templatesGroupOf('common.privacy.lead')).toBe('common');
    expect(templatesGroupOf('art.hero-1')).toBe('common');
    expect(templatesGroupOf('tpl.about.hero.title')).toBe('page-about');
    expect(templatesGroupOf('pattern.hero-split.title')).toBe('patterns');
    expect(templatesGroupOf('starter.blog.page.home.title')).toBe('starter-blog');
    expect(templatesGroupOf('tpl')).toBeNull();
    expect(templatesGroupOf('menu.home')).toBeNull();
  });

  it('tells literal label text from keys', () => {
    expect(isLiteral('=Client name')).toBe(true);
    expect(isLiteral('fields.client')).toBe(false);
  });
});

describe('placeholders', () => {
  it('lists the names of a message once each', () => {
    expect(placeholders('Hello {name}, {count} new, {name} again')).toEqual(['name', 'count']);
    expect(placeholders({ one: 'one page', other: '{count} pages in {site}' })).toEqual(['count', 'site']);
    expect(placeholders('No braces, or {not valid} ones')).toEqual([]);
  });

  it('finds placeholders a translation lost', () => {
    expect(missingPlaceholders('Saved {time}', 'Sparat')).toEqual(['time']);
    expect(missingPlaceholders('Saved {time}', 'Sparat {time}')).toEqual([]);
    expect(missingPlaceholders({ one: '{count} page', other: '{count} pages' }, { one: 'en sida', other: '{count} sidor' })).toEqual([]);
    expect(missingPlaceholders({ one: '{count} page', other: '{count} pages' }, { one: 'en sida', other: 'sidor' })).toEqual(['count']);
  });

  it('interpolates only known names', () => {
    expect(interpolate('{a} and {b}', { a: 'x' }, 'en')).toBe('x and {b}');
    expect(interpolate('{toString}', {}, 'en')).toBe('{toString}');
    expect(interpolate('no vars {a}', undefined, 'en')).toBe('no vars {a}');
  });
});
