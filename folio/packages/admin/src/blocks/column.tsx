import type { BlockEditModule } from '../editor/api';

/** Edit module for `core/column` (PLAN 12.5). W2 writes Edit, Inspector and Toolbar in P1; until then the canvas shows an empty root. */
export const columnEdit: BlockEditModule = {
  type: 'core/column',
  Edit({ shellProps }) {
    return <div {...shellProps} className={`fo-column ${shellProps.className}`} />;
  },
};
