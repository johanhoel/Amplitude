import type { BlockEditModule } from '../editor/api';

/** Edit module for `core/table` (PLAN 12.5). W2 writes Edit, Inspector and Toolbar in P1; until then the canvas shows an empty root. */
export const tableEdit: BlockEditModule = {
  type: 'core/table',
  Edit({ shellProps }) {
    return <div {...shellProps} className={`fo-table ${shellProps.className}`} />;
  },
};
