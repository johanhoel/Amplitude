import type { BlockEditModule } from '../editor/api';

/** Edit module for `core/language-switcher` (PLAN 12.5). W2 writes Edit, Inspector and Toolbar in P1; until then the canvas shows an empty root. */
export const languageSwitcherEdit: BlockEditModule = {
  type: 'core/language-switcher',
  Edit({ shellProps }) {
    return <div {...shellProps} className={`fo-language-switcher ${shellProps.className}`} />;
  },
};
