import type { BlockEditModule } from '../editor/api';

/** Edit module for `core/post-list` (PLAN 12.5). W2 writes Edit, Inspector and Toolbar in P1; until then the canvas shows an empty root. */
export const postListEdit: BlockEditModule = {
  type: 'core/post-list',
  Edit({ shellProps }) {
    return <div {...shellProps} className={`fo-post-list ${shellProps.className}`} />;
  },
};
