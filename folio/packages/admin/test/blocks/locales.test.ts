// The blocks area of the admin catalogs (PLAN 11.1): every title, description, keyword list and rich text
// placeholder the core definitions name is in English, and sv, nb, da and fi have the same keys and placeholders.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { registry } from './fixtures';

type Catalog = Record<string, string | Record<string, string>>;

/** locales/admin/blocks, found from the working directory up (vitest runs from the folio folder). */
function catalogDir(): string {
  let dir = process.cwd();
  for (;;) {
    const candidate = join(dir, 'locales', 'admin', 'blocks');
    if (existsSync(join(candidate, 'en.json'))) return candidate;
    const parent = dirname(dir);
    if (parent === dir) throw new Error('locales/admin/blocks not found');
    dir = parent;
  }
}

function load(lang: string): Catalog {
  return JSON.parse(readFileSync(join(catalogDir(), `${lang}.json`), 'utf8')) as Catalog;
}

function placeholders(value: string | Record<string, string> | undefined): string[] {
  const textOf = typeof value === 'string' ? value : Object.values(value ?? {}).join(' ');
  return [...new Set([...textOf.matchAll(/\{(\w+)\}/g)].map((m) => m[1] as string))].sort();
}

const en = load('en');

describe('locales/admin/blocks', () => {
  it('has the title, description, keywords and placeholders of every core block in English', () => {
    const missing: string[] = [];
    for (const def of registry().all()) {
      const keys = [def.title, `${def.title}.keywords`, def.description ?? `blocks.${def.type.split('/')[1]}.description`];
      for (const field of Object.values(def.richText ?? {})) if (field.placeholder) keys.push(field.placeholder);
      for (const key of keys) if (!(key in en)) missing.push(key);
    }
    expect(missing).toEqual([]);
  });

  it.each(['sv', 'nb', 'da', 'fi'])('%s has the same keys and placeholders as English, and no em dashes', (lang) => {
    const catalog = load(lang);
    expect(Object.keys(catalog).sort()).toEqual(Object.keys(en).sort());
    for (const key of Object.keys(en)) expect(placeholders(catalog[key]), key).toEqual(placeholders(en[key]));
    expect(JSON.stringify(catalog)).not.toContain('\u2014');
  });
});
