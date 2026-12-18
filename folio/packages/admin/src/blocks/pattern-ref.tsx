import type { BlockEditModule } from '../editor/api';

/** Edit module for `core/pattern-ref` (PLAN 12.5). W2 writes Edit, Inspector and Toolbar in P1; until then the canvas shows an empty root. */
export const patternRefEdit: BlockEditModule = {
  type: 'core/pattern-ref',
  Edit({ shellProps }) {
    return <div {...shellProps} className={`fo-pattern-ref ${shellProps.className}`} />;
  },
};
