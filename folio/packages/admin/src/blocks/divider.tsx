import type { BlockEditModule } from '../editor/api';

/** Edit module for `core/divider` (PLAN 12.5). W2 writes Edit, Inspector and Toolbar in P1; until then the canvas shows an empty root. */
export const dividerEdit: BlockEditModule = {
  type: 'core/divider',
  Edit({ shellProps }) {
    return <div {...shellProps} className={`fo-divider ${shellProps.className}`} />;
  },
};
