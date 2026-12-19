// core/divider (PLAN 4.5): an <hr> in the line, dots or wide style.
import type { DividerAttrs } from '@folio/shared/blocks';
import { defineModule, mod, useAttrs, useRootProps } from './common';

export const dividerEdit = defineModule<DividerAttrs>({
  type: 'core/divider',
  Edit(p) {
    const a = useAttrs(p);
    const root = useRootProps(p, a, { class: [mod('divider', a.style, 'line')] });
    return <hr {...root} />;
  },
});
