// core/navigation (PLAN 4.5, 12.6): the menu assigned to the block's location, from the editor context, with the
// same markup as the site. Links do nothing on the canvas; menus are edited on their own screen.
import type { NavigationAttrs } from '@folio/shared/blocks';
import { defineModule, mod, useAttrs } from './common';
import { SiteBlock } from './site-block';

export const navigationEdit = defineModule<NavigationAttrs>({
  type: 'core/navigation',
  Edit(p) {
    const a = useAttrs(p);
    const cls = [mod('nav', a.orientation, 'horizontal'), `fo-collapse-${a.collapse}`, mod('justify', a.justify, 'start')];
    return <SiteBlock p={p} tag="nav" extra={{ class: cls }} empty="blocks.navigation.empty" vars={{ location: a.location }} />;
  },
});
