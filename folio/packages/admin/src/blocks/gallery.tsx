import type { BlockEditModule } from '../editor/api';

/** Edit module for `core/gallery` (PLAN 12.5). W2 writes Edit, Inspector and Toolbar in P1; until then the canvas shows an empty root. */
export const galleryEdit: BlockEditModule = {
  type: 'core/gallery',
  Edit({ shellProps }) {
    return <div {...shellProps} className={`fo-gallery ${shellProps.className}`} />;
  },
};
