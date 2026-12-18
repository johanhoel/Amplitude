import { useT } from '../../app/i18n';

/** Revisions and revision compare (PLAN 12.11). W9 builds it in P1; until then it shows its heading. */
export function RevisionsScreen() {
  const t = useT();
  return <h1>{t('shell.screen.revisions')}</h1>;
}
