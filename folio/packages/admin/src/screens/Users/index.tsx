import { useT } from '../../app/i18n';

/** Users: list, add and edit (PLAN 13.1). W8 builds it in P2; until then it shows its heading. */
export function UsersScreen() {
  const t = useT();
  return <h1>{t('shell.screen.users')}</h1>;
}
