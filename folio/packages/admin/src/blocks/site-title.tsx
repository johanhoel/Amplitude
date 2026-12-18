import type { BlockEditModule } from '../editor/api';

/** Edit module for `core/site-title` (PLAN 12.5). W2 writes Edit, Inspector and Toolbar in P1; until then the canvas shows an empty root. */
export const siteTitleEdit: BlockEditModule = {
  type: 'core/site-title',
  Edit({ shellProps }) {
    return <div {...shellProps} className={`fo-site-title ${shellProps.className}`} />;
  },
};
