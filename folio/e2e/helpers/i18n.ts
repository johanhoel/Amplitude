// The English admin and site strings for selectors and expected texts, read from locales/admin/**/en.json and
// locales/site/en.json (PLAN 11.1), so a spec finds "Log in" by its key and keeps working when the wording
// changes.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createTranslator, type Catalog, type TranslateVars } from '@folio/shared/i18n';

const adminLocales = fileURLToPath(new URL('../../locales/admin/', import.meta.url));

function readCatalogs(dir: string, merged: Record<string, unknown>): void {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) readCatalogs(path, merged);
    else if (entry.name === 'en.json') Object.assign(merged, JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown>);
  }
}

/** Every English admin catalog, nested folders included (locales/admin/editor/dnd/en.json), as the server reads them. */
function englishAdminCatalog(): Catalog {
  const merged: Record<string, unknown> = {};
  readCatalogs(adminLocales, merged);
  return merged as Catalog;
}

const catalog = englishAdminCatalog();
const translate = createTranslator({ catalogs: { shipped: { en: catalog } }, lang: 'en', locale: 'en', onMissing: () => {} });

/** The English text of an admin key (`shell.login.submit` gives "Log in"). Throws for an unknown key. */
export function en(key: string, vars?: TranslateVars): string {
  if (!Object.hasOwn(catalog, key)) throw new Error(`No English text for "${key}" in locales/admin/**/en.json`);
  return translate(key, vars);
}

const siteCatalog = JSON.parse(readFileSync(fileURLToPath(new URL('../../locales/site/en.json', import.meta.url)), 'utf8')) as Catalog;
const translateSite = createTranslator({ catalogs: { shipped: { en: siteCatalog } }, lang: 'en', locale: 'en', onMissing: () => {} });

/** The English text of a public site key from locales/site/en.json (`embed.load_video` gives "Load video"). */
export function siteEn(key: string, vars?: TranslateVars): string {
  if (!Object.hasOwn(siteCatalog, key)) throw new Error(`No English text for "${key}" in locales/site/en.json`);
  return translateSite(key, vars);
}
