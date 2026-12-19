// core/buttons (PLAN 4.5, 12.7): a row of core/button children, rendered straight into the row.
import type { ButtonsAttrs } from '@folio/shared/blocks';
import { defineModule, mod, useAttrs, useRootProps } from './common';

export const buttonsEdit = defineModule<ButtonsAttrs>({
  type: 'core/buttons',
  Edit(p) {
    const a = useAttrs(p);
    const root = useRootProps(p, a, { class: [mod('justify', a.justify, 'start'), mod('stack', a.stack, 'never')] });
    const { InnerBlocks } = p;
    return (
      <div {...root}>
        <InnerBlocks orientation="horizontal" />
      </div>
    );
  },
});
