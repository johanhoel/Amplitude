// core/language-switcher (PLAN 4.5, 12.6): links to the home page of each public content language, from the
// editor context. It shows only when the site has more than one; the canvas says so until then.
import type { LanguageSwitcherAttrs } from '@folio/shared/blocks';
import { defineModule, mod, useAttrs } from './common';
import { SiteBlock } from './site-block';

export const languageSwitcherEdit = defineModule<LanguageSwitcherAttrs>({
  type: 'core/language-switcher',
  Edit(p) {
    const a = useAttrs(p);
    return <SiteBlock p={p} tag="nav" extra={{ class: [mod('style', a.style, 'list')] }} empty="blocks.language-switcher.empty" />;
  },
});
