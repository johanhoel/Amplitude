import { useT } from '../../app/i18n';

/** Settings > Languages (PLAN 11.4). W12 builds it in P3; until then it shows its heading. */
export function LanguagesScreen() {
  const t = useT();
  return <h1>{t('shell.screen.languages')}</h1>;
}
