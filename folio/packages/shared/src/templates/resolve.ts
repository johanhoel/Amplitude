// The marker resolver (PLAN 10.6): turns the TemplateBlock tree of a template, pattern, part or starter file into
// blocks, in the language of the page.

import type { Translate } from '../i18n/types.js';
import type { Block } from '../schema/index.js';
import type { TemplateBlock } from './types.js';

export type ResolveMode = 'insert' | 'part-default';

export interface ResolveTemplateOptions {
  /** The target language: `$t` markers resolve in it, English as fallback. */
  lang: string;
  /** The domain of the file's strings: `templates` for core files, `theme.<id>` or `plugin.<id>` for theirs. */
  domain: string;
  /** `insert`: every block gets a new random id. `part-default`: ids are `b_` and the first 10 hex characters of
   * sha256(`<theme>/<area>/<path of the block in the tree>`), the same on every render (8.6.6 step 4). */
  mode: ResolveMode;
  /** t() for `domain` in `lang` (the server's translatorFor). */
  t: Translate;
  /** True when a block type is registered at insert time: a block whose type is not uses its `$fallback`. */
  isRegistered(type: string): boolean;
  /** Server callback for `{"$media": "art:<name>"}`: imports the art once (or finds it) and gives its media id. */
  media(name: string): Promise<number>;
  /** `{"$link": "page:<key>"}`: starters give the `folio:post/<group>` of that page. Without it, `home` gives
   * '/' and any other key '#'. */
  link?(key: string): string;
  /** The site timezone for `$date` markers. */
  timeZone: string;
  /** Insert or import time in ms; defaults to Date.now(). */
  now?: number;
  /** `part-default` mode: the theme and area whose default part this is. */
  part?: { theme: string; area: string };
}

/**
 * Resolves the markers of 10.6 and gives blocks with ids: `$t` text, `$media` ids, `$link` hrefs, `$date` times,
 * and `$fallback` in place of a block whose type is not registered (an empty `$fallback` drops it).
 */
export async function resolveTemplate(
  _blocks: readonly TemplateBlock[],
  _opts: ResolveTemplateOptions,
): Promise<Block[]> {
  throw new Error('resolveTemplate is not implemented until P1');
}
