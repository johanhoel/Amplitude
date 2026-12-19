// core/social-links (PLAN 4.5): the icons and names of the block's profile links, as the site shows them. Links are
// added and ordered in the block settings; the canvas shows a note while there are none.
import type { SocialLinksAttrs } from '@folio/shared/blocks';
import { defineModule, mod, useAttrs } from './common';
import { SiteBlock } from './site-block';

export const socialLinksEdit = defineModule<SocialLinksAttrs>({
  type: 'core/social-links',
  Edit(p) {
    const a = useAttrs(p);
    const cls = [mod('social', a.size, 'm'), mod('style', a.style, 'icon')];
    return <SiteBlock p={p} tag="ul" extra={{ class: cls }} empty="blocks.social-links.empty" />;
  },
});
