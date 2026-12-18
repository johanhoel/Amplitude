import type { BlockEditModule } from '../editor/api';

/** Edit module for `core/section` (PLAN 12.5). W2 writes Edit, Inspector and Toolbar in P1; until then the canvas shows an empty root. */
export const sectionEdit: BlockEditModule = {
  type: 'core/section',
  Edit({ shellProps }) {
    return <div {...shellProps} className={`fo-section ${shellProps.className}`} />;
  },
};
