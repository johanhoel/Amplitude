import type { BlockEditModule } from '../editor/api';

/** Edit module for `core/cover` (PLAN 12.5). W2 writes Edit, Inspector and Toolbar in P1; until then the canvas shows an empty root. */
export const coverEdit: BlockEditModule = {
  type: 'core/cover',
  Edit({ shellProps }) {
    return <div {...shellProps} className={`fo-cover ${shellProps.className}`} />;
  },
};
