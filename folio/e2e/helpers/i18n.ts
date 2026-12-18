// The English admin strings for selectors and expected texts, read from locales/admin/<area>/en.json (PLAN 11.1),
// so a spec finds "Log in" by its key and keeps working when the wording changes.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createTranslator, type Catalog, type TranslateVars } from '@folio/shared/i18n';

const adminLocales = fileURLToPath(new URL('../../locales/admin/', import.meta.url));

function englishAdminCatalog(): Catalog {
  const merged: Record<string, unknown> = {};
  for (const area of readdirSync(adminLocales, { withFileTypes: true })) {
    if (!area.isDirectory()) continue;
    let text: string;
    try {
      text = readFileSync(join(adminLocales, area.name, 'en.json'), 'utf8');
    } catch (_e) {
      continue;
    }
    Object.assign(merged, JSON.parse(text) as Record<string, unknown>);
  }
  return merged as Catalog;
}

const catalog = englishAdminCatalog();
const translate = createTranslator({ catalogs: { shipped: { en: catalog } }, lang: 'en', locale: 'en', onMissing: () => {} });

/** The English text of an admin key (`shell.login.submit` gives "Log in"). Throws for an unknown key. */
export function en(key: string, vars?: TranslateVars): string {
  if (!Object.hasOwn(catalog, key)) throw new Error(`No English text for "${key}" in locales/admin/*/en.json`);
  return translate(key, vars);
}
