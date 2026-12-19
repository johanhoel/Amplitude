import { useT } from '../app/i18n';

/** Plugin admin pages (PLAN 9.8). W8 builds it in P3; until then it shows its heading. */
export function PluginPageScreen() {
  const t = useT();
  return <h1>{t('shell.screen.plugin_page')}</h1>;
}
