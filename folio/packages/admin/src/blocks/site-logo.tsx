import type { BlockEditModule } from '../editor/api';

/** Edit module for `core/site-logo` (PLAN 12.5). W2 writes Edit, Inspector and Toolbar in P1; until then the canvas shows an empty root. */
export const siteLogoEdit: BlockEditModule = {
  type: 'core/site-logo',
  Edit({ shellProps }) {
    return <div {...shellProps} className={`fo-site-logo ${shellProps.className}`} />;
  },
};
