import { useT } from '../../app/i18n';

/** Settings sections (PLAN 13.1). W8 builds it in P2; until then it shows its heading. */
export function SettingsScreen() {
  const t = useT();
  return <h1>{t('shell.screen.settings')}</h1>;
}

/** Settings > Updates (PLAN 13.15). W8 builds it in P2; until then it shows its heading. */
export function UpdatesScreen() {
  const t = useT();
  return <h1>{t('shell.screen.updates')}</h1>;
}
