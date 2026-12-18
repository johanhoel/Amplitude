import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createAdminI18n,
  createEnglishTranslate,
  ENGLISH_CATALOG,
  I18nProvider,
  loadAdminI18n,
  useI18n,
  useT,
} from '../src/app/i18n';
import { json } from './helpers';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('admin i18n', () => {
  it('bundles the English catalogs of every admin area', () => {
    expect(ENGLISH_CATALOG['shell.skip_link']).toBe('Skip to content');
    expect(ENGLISH_CATALOG['settings.section.general']).toBe('General');
    expect(ENGLISH_CATALOG['users.menu.all']).toBe('All users');
    expect(ENGLISH_CATALOG['tools.menu.site_health']).toBe('Site health');
  });

  it('picks plurals and fills placeholders', () => {
    const t = createEnglishTranslate();
    expect(t('shell.form.error_summary', { count: 1 })).toBe('There is 1 problem with this form');
    expect(t('shell.form.error_summary', { count: 3 })).toBe('There are 3 problems with this form');
    expect(t('shell.document_title', { screen: 'Pages', site: 'Birch & Brook' })).toBe('Pages ‹ Birch & Brook');
  });

  it('returns a missing key as itself and literal text without its =', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const t = createEnglishTranslate();
    expect(t('shell.no_such_key')).toBe('shell.no_such_key');
    expect(t('=Client name')).toBe('Client name');
    warn.mockRestore();
  });

  it('uses the bundle first and the bundled English for keys it lacks', () => {
    const i18n = createAdminI18n({ lang: 'sv', catalog: { 'shell.skip_link': 'Hoppa till innehållet' } });
    expect(i18n.t('shell.skip_link')).toBe('Hoppa till innehållet');
    expect(i18n.t('shell.bar.logout')).toBe('Log out');
    expect(i18n.locale).toBe('sv-SE');
    expect(i18n.dir).toBe('ltr');
    expect(i18n.formatNumber(1234.5)).toBe('1\u00a0234,5');
  });

  it('formats dates in the admin locale and the given zone', () => {
    const i18n = createAdminI18n({ lang: 'fi', catalog: {}, timeZone: 'Europe/Helsinki' });
    expect(i18n.formatDate(Date.UTC(2026, 11, 1, 10), 'long')).toBe('1. joulukuuta 2026');
  });

  it('loads GET /api/v1/i18n/bundle for the language', async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL) =>
      json(200, { lang: 'sv', catalogs: { admin: { 'shell.bar.logout': 'Logga ut' } } }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const i18n = await loadAdminI18n('sv');
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe('/api/v1/i18n/bundle?lang=sv&domains=admin');
    expect(i18n.lang).toBe('sv');
    expect(i18n.t('shell.bar.logout')).toBe('Logga ut');
  });

  it('falls back to the bundled English when the bundle cannot load', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('Failed to fetch');
      }),
    );
    const i18n = await loadAdminI18n('sv');
    expect(i18n.lang).toBe('en');
    expect(i18n.t('shell.bar.logout')).toBe('Log out');
  });

  it('gives screens t() and the language through the provider', () => {
    function Probe() {
      const t = useT();
      const { lang } = useI18n();
      return (
        <p>
          {lang}: {t('shell.bar.logout')}
        </p>
      );
    }
    render(
      <I18nProvider value={createAdminI18n({ lang: 'nb', catalog: { 'shell.bar.logout': 'Logg ut' } })}>
        <Probe />
      </I18nProvider>,
    );
    expect(screen.getByText('nb: Logg ut')).toBeTruthy();
  });
});
