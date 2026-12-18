import type { BlockEditModule } from '../editor/api';

/** Edit module for `core/site-tagline` (PLAN 12.5). W2 writes Edit, Inspector and Toolbar in P1; until then the canvas shows an empty root. */
export const siteTaglineEdit: BlockEditModule = {
  type: 'core/site-tagline',
  Edit({ shellProps }) {
    return <div {...shellProps} className={`fo-site-tagline ${shellProps.className}`} />;
  },
};
