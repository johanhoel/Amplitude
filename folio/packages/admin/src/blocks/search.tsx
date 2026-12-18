import type { BlockEditModule } from '../editor/api';

/** Edit module for `core/search` (PLAN 12.5). W2 writes Edit, Inspector and Toolbar in P1; until then the canvas shows an empty root. */
export const searchEdit: BlockEditModule = {
  type: 'core/search',
  Edit({ shellProps }) {
    return <div {...shellProps} className={`fo-search ${shellProps.className}`} />;
  },
};
