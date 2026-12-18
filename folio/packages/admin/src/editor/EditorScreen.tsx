import { useT } from '../app/i18n';

/** The block editor for posts, pages and custom post types (PLAN 12). W9 builds it in P1; until then it shows its heading. */
export function EditorScreen() {
  const t = useT();
  return <h1>{t('shell.screen.editor')}</h1>;
}
