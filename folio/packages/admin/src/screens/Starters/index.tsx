import { useT } from '../../app/i18n';

/** Starter sites (PLAN 10.5). W11 builds it in P3; until then it shows its heading. */
export function StartersScreen() {
  const t = useT();
  return <h1>{t('shell.screen.starters')}</h1>;
}
