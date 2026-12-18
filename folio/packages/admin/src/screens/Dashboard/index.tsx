import { useT } from '../../app/i18n';

/** Dashboard (PLAN 13.3). W7 builds it in P2; until then it shows its heading. */
export function DashboardScreen() {
  const t = useT();
  return <h1>{t('shell.screen.dashboard')}</h1>;
}
