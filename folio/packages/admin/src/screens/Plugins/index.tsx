import { useT } from '../../app/i18n';

/** Plugins (PLAN 13.5). W10 builds it in P3; until then it shows its heading. */
export function PluginsScreen() {
  const t = useT();
  return <h1>{t('shell.screen.plugins')}</h1>;
}

/** Plugin settings (PLAN 13.5). W10 builds it in P3; until then it shows its heading. */
export function PluginSettingsScreen() {
  const t = useT();
  return <h1>{t('shell.screen.plugin_settings')}</h1>;
}
