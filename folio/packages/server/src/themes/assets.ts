// Theme asset URLs (PLAN 8.4 `asset()`, 8.6.1, 8.6.3): files under a theme's assets/ folder are served by
// app.ts at /themes/<id>/assets/*, looked up in the child first, then the parent.
import { themeFile, themeIdOfDir, type MergedTheme } from './loader.js';

function assetRel(path: string): string {
  const clean = path.replace(/^\/+/, '');
  return clean.startsWith('assets/') ? clean : `assets/${clean}`;
}

/** The URL of a theme asset with the theme version as a cache key, or '' when no folder has the file. */
export function themeAssetUrl(theme: MergedTheme, path: string): string {
  const rel = assetRel(path);
  const file = themeFile(theme, rel);
  if (!file) return '';
  return `/themes/${themeIdOfDir(theme, file)}/${rel}?v=${encodeURIComponent(theme.version)}`;
}

/** The stylesheets of `styles.content` or `styles.site`, parent first, each once (8.6.3). */
export function themeStyleUrls(theme: MergedTheme, kind: 'content' | 'site'): string[] {
  const urls: string[] = [];
  for (const rel of theme.styles[kind]) {
    const url = themeAssetUrl(theme, rel);
    if (url !== '' && !urls.includes(url)) urls.push(url);
  }
  return urls;
}

/** The theme's progressive-enhancement scripts (8.6.2 `scripts`). */
export function themeScriptUrls(theme: MergedTheme): string[] {
  const urls: string[] = [];
  for (const rel of theme.scripts ?? []) {
    const url = themeAssetUrl(theme, rel);
    if (url !== '' && !urls.includes(url)) urls.push(url);
  }
  return urls;
}
