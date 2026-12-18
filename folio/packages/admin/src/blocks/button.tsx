import type { BlockEditModule } from '../editor/api';

/** Edit module for `core/button` (PLAN 12.5). W2 writes Edit, Inspector and Toolbar in P1; until then the canvas shows an empty root. */
export const buttonEdit: BlockEditModule = {
  type: 'core/button',
  Edit({ shellProps }) {
    return <div {...shellProps} className={`fo-button ${shellProps.className}`} />;
  },
};
