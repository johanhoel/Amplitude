// core/search (PLAN 4.5, 12.6): the search form with the block's label, placeholder and button text. The form is
// inert on the canvas; its texts are set in the block settings.
import type { SearchAttrs } from '@folio/shared/blocks';
import { defineModule } from './common';
import { SiteBlock } from './site-block';

export const searchEdit = defineModule<SearchAttrs>({
  type: 'core/search',
  Edit(p) {
    return <SiteBlock p={p} tag="form" />;
  },
});
