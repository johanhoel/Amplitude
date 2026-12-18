// The content language of a site path (PLAN 11.8, 8.1 step 4, 3.5): the first path segment against the public
// languages' prefixes. W12 builds the prefixes with content languages in P3; until then every path is in the default
// language, without a prefix.
import { getOption } from '../db/options.js';
import { runtimeDb } from '../runtime/context.js';

export interface ResolvedLanguage {
  lang: string;
  /** The matched `url_prefix`; '' for the default language. */
  prefix: string;
  /** The path after the prefix, starting with '/'. */
  rest: string;
  /** False for a non-public language, whose prefix answers 404 to people who cannot edit posts (8.1 step 9). */
  isPublic: boolean;
}

export function resolveLanguage(path: string): ResolvedLanguage {
  const lang = getOption<string>(runtimeDb(), 'default_language', 'en');
  return { lang, prefix: '', rest: path, isPublic: true };
}
