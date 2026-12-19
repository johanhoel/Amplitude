// core/site-title (PLAN 4.5, 12.6): the site title as the site shows it, from the editor context. The title is a
// site option, set under Settings; the block's own settings are the tag and the link.
import type { SiteTitleAttrs } from '@folio/shared/blocks';
import { defineModule } from './common';
import { SiteBlock } from './site-block';

export const siteTitleEdit = defineModule<SiteTitleAttrs>({
  type: 'core/site-title',
  Edit(p) {
    const tag = p.block.attrs.tag === 'h1' ? 'h1' : 'p';
    return <SiteBlock p={p} tag={tag} empty="blocks.site-title.empty" />;
  },
});
