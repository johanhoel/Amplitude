// Block search for the library and the quick inserter (PLAN 12.8, 12.13): the translated title, the English
// keywords, the translated '<title>.keywords' list and the type name, without regard to case or accents.
import type { Translate } from '@folio/shared/i18n';
import type { BlockDef } from '@folio/shared/registry';
import { translatedKeywords } from '../rich-text/slash';

/** Lower case without accents: 'Überschrift' and 'uberschrift' match. */
export function fold(s: string): string {
  return s.normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase();
}

/** How well a block matches a folded query: 0 for no match, 5 for a title that starts with it. */
export function matchScore(def: Pick<BlockDef, 'type' | 'title' | 'keywords'>, t: Translate, folded: string): number {
  const title = fold(t(def.title));
  const words = [...def.keywords, ...translatedKeywords(t, def.title)].map(fold);
  const name = fold(def.type.slice(def.type.indexOf('/') + 1));
  if (title.startsWith(folded)) return 5;
  if (title.split(/\s+/).some((w) => w.startsWith(folded))) return 4;
  if (words.some((w) => w.startsWith(folded))) return 3;
  if (name.startsWith(folded)) return 2;
  if (title.includes(folded) || words.some((w) => w.includes(folded)) || name.includes(folded)) return 1;
  return 0;
}

/** The blocks matching `query`, best first, in their given order within a score. An empty query keeps all. */
export function searchDefs<D extends Pick<BlockDef, 'type' | 'title' | 'keywords'>>(defs: readonly D[], t: Translate, query: string): D[] {
  const folded = fold(query.trim());
  if (folded === '') return [...defs];
  return defs
    .map((def, order) => ({ def, order, score: matchScore(def, t, folded) }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || a.order - b.order)
    .map((x) => x.def);
}
