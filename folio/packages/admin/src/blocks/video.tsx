import type { BlockEditModule } from '../editor/api';

/** Edit module for `core/video` (PLAN 12.5). W2 writes Edit, Inspector and Toolbar in P1; until then the canvas shows an empty root. */
export const videoEdit: BlockEditModule = {
  type: 'core/video',
  Edit({ shellProps }) {
    return <div {...shellProps} className={`fo-video ${shellProps.className}`} />;
  },
};
