import type { BlockEditModule } from '../editor/api';

/** Edit module for `core/code` (PLAN 12.5). W2 writes Edit, Inspector and Toolbar in P1; until then the canvas shows an empty root. */
export const codeEdit: BlockEditModule = {
  type: 'core/code',
  Edit({ shellProps }) {
    return <div {...shellProps} className={`fo-code ${shellProps.className}`} />;
  },
};
