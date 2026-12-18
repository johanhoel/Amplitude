import { useMatch } from 'react-router';
import { useT } from '../../app/i18n';

/** Posts, pages and custom post type lists (PLAN 13.4). W4 builds it in P1; until then it shows its heading. */
export function PostsScreen() {
  const t = useT();
  const pages = useMatch('/pages') !== null;
  return <h1>{pages ? t('shell.screen.pages') : t('shell.screen.posts')}</h1>;
}
