// core/paragraph (PLAN 4.5, 12.4): one <p> that is also the rich text field. Drop cap is a block setting.
import type { ParagraphAttrs } from '@folio/shared/blocks';
import { defineModule, useAttrs, useRootProps } from './common';

export const paragraphEdit = defineModule<ParagraphAttrs>({
  type: 'core/paragraph',
  Edit(p) {
    const a = useAttrs(p);
    const root = useRootProps(p, a, { class: [a.dropCap ? 'fo-drop-cap' : null] });
    const { RichText } = p;
    return <RichText attr="text" tag="p" rootProps={root} />;
  },
});
