import type { BlockEditModule } from '../editor/api';

/** Edit module for `core/heading` (PLAN 12.5). W2 writes Edit, Inspector and Toolbar in P1; until then the canvas shows an empty root. */
export const headingEdit: BlockEditModule = {
  type: 'core/heading',
  Edit({ shellProps }) {
    return <div {...shellProps} className={`fo-heading ${shellProps.className}`} />;
  },
};
