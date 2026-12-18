import { useT } from '../../app/i18n';

/** Comments (PLAN 13.7). W7 builds it in P2; until then it shows its heading. */
export function CommentsScreen() {
  const t = useT();
  return <h1>{t('shell.screen.comments')}</h1>;
}
