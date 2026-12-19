// core/column (PLAN 4.5, 12.7): one column of core/columns; its children render straight into it.
import type { ColumnAttrs } from '@folio/shared/blocks';
import { defineModule, mod, useAttrs, useRootProps } from './common';

export const columnEdit = defineModule<ColumnAttrs>({
  type: 'core/column',
  Edit(p) {
    const a = useAttrs(p);
    const root = useRootProps(p, a, { class: [mod('valign', a.vAlign, 'inherit')] });
    const { InnerBlocks } = p;
    return (
      <div {...root}>
        <InnerBlocks />
      </div>
    );
  },
});
