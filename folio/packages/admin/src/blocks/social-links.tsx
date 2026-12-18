import type { BlockEditModule } from '../editor/api';

/** Edit module for `core/social-links` (PLAN 12.5). W2 writes Edit, Inspector and Toolbar in P1; until then the canvas shows an empty root. */
export const socialLinksEdit: BlockEditModule = {
  type: 'core/social-links',
  Edit({ shellProps }) {
    return <div {...shellProps} className={`fo-social-links ${shellProps.className}`} />;
  },
};
