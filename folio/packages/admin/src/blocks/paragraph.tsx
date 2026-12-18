import type { BlockEditModule } from '../editor/api';

/** Edit module for `core/paragraph` (PLAN 12.5). W2 writes Edit, Inspector and Toolbar in P1; until then the canvas shows an empty root. */
export const paragraphEdit: BlockEditModule = {
  type: 'core/paragraph',
  Edit({ shellProps }) {
    return <div {...shellProps} className={`fo-paragraph ${shellProps.className}`} />;
  },
};
