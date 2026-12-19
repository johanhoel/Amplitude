import type { Router } from 'express';
import type { AppDeps } from '../app.js';
import { requireCap } from '../auth/guard.js';
import { requestLanguage, sessionUser } from '../i18n/admin-language.js';
import { translatorFor } from '../i18n/catalogs.js';
import { themeAssetUrl, themeStyleUrls } from '../themes/assets.js';
import { activeTheme, listThemes, themeById, themeError } from '../themes/loader.js';
import { themeSettingValues } from '../themes/settings.js';
import { themeCssUrl } from '../themes/tokens.js';
import { notImplemented } from './index.js';

/**
 * The active theme for the editor and the theme list (PLAN 7.4, 8.6). Owner: W6. Activation, install and delete
 * arrive with child themes and Customize in P2 and answer 501 not_implemented until then. Labels are the theme's
 * strings in the admin language.
 */
export function register(router: Router, deps: AppDeps): void {
  router.get('/theme', async (req, res) => {
    await requireCap(res, 'edit_posts');
    const theme = activeTheme();
    const t = translatorFor(`theme.${theme.id}`, requestLanguage(req, sessionUser(res), deps.db));
    const label = (key: string): string => t(key);
    // Palette, font size and font family names are the theme's keys ("palette.base"); the color swatches and the
    // size and font choices show them, so they go out translated. Slugs and values stay as they are.
    const named = <T extends { name: string }>(list: readonly T[]): T[] => list.map((entry) => ({ ...entry, name: label(entry.name) }));
    const tokens = {
      ...theme.tokens,
      palette: named(theme.tokens.palette),
      fontSizes: named(theme.tokens.fontSizes),
      fontFamilies: named(theme.tokens.fontFamilies),
    };
    res.json({
      id: theme.id,
      parent: theme.parent ?? null,
      tokens,
      layouts: Object.entries(theme.layouts).map(([key, l]) => ({
        key,
        label: label(l.label),
        parts: l.parts,
        ...(l.postTypes ? { postTypes: l.postTypes } : {}),
      })),
      areas: Object.entries(theme.areas).map(([key, a]) => ({ key, label: label(a.label), tag: a.tag ?? null })),
      menuLocations: Object.entries(theme.menus).map(([key, l]) => ({ key, label: label(l) })),
      settings: themeSettingValues(deps.db, theme),
      cssUrls: ['/_folio/blocks.css', themeCssUrl(deps.db, theme), ...themeStyleUrls(theme, 'content')],
    });
  });

  router.get('/themes', async (req, res) => {
    await requireCap(res, 'switch_themes');
    const lang = requestLanguage(req, sessionUser(res), deps.db);
    const active = activeTheme().id;
    res.json(
      listThemes().map((record) => {
        const merged = themeById(record.id);
        const m = record.manifest;
        const t = translatorFor(`theme.${record.id}`, lang);
        return {
          id: record.id,
          name: m ? t(m.name) : record.id,
          version: m?.version ?? '',
          parent: m?.parent ?? null,
          description: m ? t(m.description) : '',
          // app.ts serves theme files under assets/ only.
          screenshotUrl: merged && m && m.screenshot.startsWith('assets/') ? themeAssetUrl(merged, m.screenshot) || null : null,
          origin: record.origin,
          active: record.id === active,
          error: record.error ?? (merged ? null : themeError(record.id)),
        };
      }),
    );
  });

  router.all(['/themes/:id/activate', '/themes/:id'], notImplemented('P2'));
  router.post('/themes', notImplemented('P2'));
}
