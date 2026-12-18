import type { BlockEditModule } from '../editor/api';

/** Edit module for `core/spacer` (PLAN 12.5). W2 writes Edit, Inspector and Toolbar in P1; until then the canvas shows an empty root. */
export const spacerEdit: BlockEditModule = {
  type: 'core/spacer',
  Edit({ shellProps }) {
    return <div {...shellProps} className={`fo-spacer ${shellProps.className}`} />;
  },
};
