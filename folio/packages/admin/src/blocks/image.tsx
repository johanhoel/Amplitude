import type { BlockEditModule } from '../editor/api';

/** Edit module for `core/image` (PLAN 12.5). W2 writes Edit, Inspector and Toolbar in P1; until then the canvas shows an empty root. */
export const imageEdit: BlockEditModule = {
  type: 'core/image',
  Edit({ shellProps }) {
    return <div {...shellProps} className={`fo-image ${shellProps.className}`} />;
  },
};
