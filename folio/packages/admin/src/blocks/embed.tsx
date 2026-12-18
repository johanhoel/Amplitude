import type { BlockEditModule } from '../editor/api';

/** Edit module for `core/embed` (PLAN 12.5). W2 writes Edit, Inspector and Toolbar in P1; until then the canvas shows an empty root. */
export const embedEdit: BlockEditModule = {
  type: 'core/embed',
  Edit({ shellProps }) {
    return <div {...shellProps} className={`fo-embed ${shellProps.className}`} />;
  },
};
