import type { BlockEditModule } from '../editor/api';

/** Edit module for `core/file` (PLAN 12.5). W2 writes Edit, Inspector and Toolbar in P1; until then the canvas shows an empty root. */
export const fileEdit: BlockEditModule = {
  type: 'core/file',
  Edit({ shellProps }) {
    return <div {...shellProps} className={`fo-file ${shellProps.className}`} />;
  },
};
