import { useT } from '../../app/i18n';

/** Appearance > Customize (PLAN 13.1, D37). W6 builds it in P2; until then it shows its heading. */
export function CustomizeScreen() {
  const t = useT();
  return <h1>{t('shell.screen.customize')}</h1>;
}
