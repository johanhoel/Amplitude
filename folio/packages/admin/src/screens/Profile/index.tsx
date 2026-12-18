import { useT } from '../../app/i18n';

/** Profile (PLAN 13.1, 13.14). W8 builds it in P2; until then it shows its heading. */
export function ProfileScreen() {
  const t = useT();
  return <h1>{t('shell.screen.profile')}</h1>;
}
