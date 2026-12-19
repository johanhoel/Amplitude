// The editor's nested catalogs (locales/admin/editor/<part>/<lang>.json) for the dnd and list view tests. The
// bundled English fallback already holds them; the other languages are merged in here, by folder.
import type { Catalog } from '@folio/shared/i18n';
import { createAdminI18n, ENGLISH_CATALOG, type AdminI18n } from '../../../src/app/i18n';

const files = import.meta.glob<Catalog>('../../../../../locales/admin/editor/*/*.json', { eager: true, import: 'default' });

export const LANGUAGES = ['en', 'sv', 'nb', 'da', 'fi'] as const;
export type Lang = (typeof LANGUAGES)[number];

/** The nested editor catalogs of one language, merged, keyed by the folder they come from as well. */
export function nestedCatalog(lang: string, folder?: string): Catalog {
  const out: Catalog = {};
  for (const [path, catalog] of Object.entries(files)) {
    const match = /\/editor\/([^/]+)\/([^/]+)\.json$/.exec(path);
    if (match === null || match[2] !== lang) continue;
    if (folder !== undefined && match[1] !== folder) continue;
    Object.assign(out, catalog);
  }
  return out;
}

/** Block titles and placeholders of the tests' registry (fixtures.ts names them blocks.<name>.*). */
export const TITLES: Catalog = {
  'blocks.paragraph.title': 'Paragraph',
  'blocks.heading.title': 'Heading',
  'blocks.group.title': 'Group',
  'blocks.columns.title': 'Columns',
  'blocks.column.title': 'Column',
  'blocks.section.title': 'Section',
  'blocks.image.title': 'Image',
  'blocks.paragraph.placeholder': 'Type / to choose a block',
  'blocks.heading.placeholder': 'Heading',
  'blocks.image.caption_placeholder': 'Add a caption',
};

/** The admin i18n of a language with the nested editor catalogs and the test block titles. */
export function editorI18n(lang: Lang = 'en'): AdminI18n {
  const english = { ...ENGLISH_CATALOG, ...nestedCatalog('en'), ...TITLES };
  if (lang === 'en') return createAdminI18n({ lang, english });
  return createAdminI18n({ lang, english, catalog: { ...nestedCatalog(lang), ...TITLES } });
}
