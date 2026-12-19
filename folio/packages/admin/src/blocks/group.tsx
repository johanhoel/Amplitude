// core/group (PLAN 4.5, 12.7): children in a stack, a row or a grid. The children render straight into the
// group's root, so the layout classes and gap apply to them as on the site.
import type { GroupAttrs } from '@folio/shared/blocks';
import { spaceValue } from '@folio/shared/render';
import { defineModule, mod, useAttrs, useRootProps } from './common';

export const groupEdit = defineModule<GroupAttrs>({
  type: 'core/group',
  Edit(p) {
    const a = useAttrs(p);
    const style: Record<string, string> = { '--fo-gap': spaceValue(a.gap) ?? '0' };
    if (a.layout === 'grid') style['--fo-grid-cols'] = String(a.gridColumns);
    const root = useRootProps(p, a, {
      class: [
        mod('layout', a.layout, 'stack'),
        mod('justify', a.justify, 'start'),
        mod('align', a.align, 'stretch'),
        a.layout === 'row' && !a.wrap ? 'fo-nowrap' : null,
      ],
      style,
    });
    const { InnerBlocks } = p;
    return (
      <div {...root}>
        <InnerBlocks />
      </div>
    );
  },
});
