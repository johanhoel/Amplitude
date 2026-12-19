// core/site-logo (PLAN 4.5, 12.6): the logo from the editor context at the block's width, the site title when
// there is no logo and the block falls back to it, else a note.
import type { SiteLogoAttrs } from '@folio/shared/blocks';
import { useMemo } from 'react';
import { defineModule } from './common';
import { SiteBlock } from './site-block';

export const siteLogoEdit = defineModule<SiteLogoAttrs>({
  type: 'core/site-logo',
  Edit(p) {
    const { width, className } = p.block.attrs;
    const size = Math.min(400, Math.max(32, Math.round(typeof width === 'number' ? width : 120)));
    // `width` is the logo's width here, not the style attribute, so render() passes only className to blockAttrs.
    const rootAttrs = useMemo(() => (className === undefined ? {} : { className }), [className]);
    return <SiteBlock p={p} tag="div" rootAttrs={rootAttrs} extra={{ style: { '--fo-logo-width': `${size}px` } }} empty="blocks.site-logo.empty" />;
  },
});
