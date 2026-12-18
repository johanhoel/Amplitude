import type { BlockEditModule } from '../editor/api';

/** Edit module for `core/quote` (PLAN 12.5). W2 writes Edit, Inspector and Toolbar in P1; until then the canvas shows an empty root. */
export const quoteEdit: BlockEditModule = {
  type: 'core/quote',
  Edit({ shellProps }) {
    return <div {...shellProps} className={`fo-quote ${shellProps.className}`} />;
  },
};
