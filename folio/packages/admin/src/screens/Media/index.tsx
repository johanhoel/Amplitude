import { useT } from '../../app/i18n';

/** Media library (PLAN 13.6). W5 builds it in P1; until then it shows its heading. */
export function MediaScreen() {
  const t = useT();
  return <h1>{t('shell.screen.media')}</h1>;
}
