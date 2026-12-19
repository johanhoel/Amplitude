// core/site-tagline (PLAN 4.5, 12.6): the site tagline from the editor context, or a note while it is empty.
import type { SiteTaglineAttrs } from '@folio/shared/blocks';
import { defineModule } from './common';
import { SiteBlock } from './site-block';

export const siteTaglineEdit = defineModule<SiteTaglineAttrs>({
  type: 'core/site-tagline',
  Edit(p) {
    return <SiteBlock p={p} tag="p" empty="blocks.site-tagline.empty" />;
  },
});
