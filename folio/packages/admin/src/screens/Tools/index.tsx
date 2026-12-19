import { useT } from '../../app/i18n';

/** Tools index (PLAN 13.1). W8 builds it in P2; until then it shows its heading. */
export function ToolsScreen() {
  const t = useT();
  return <h1>{t('shell.screen.tools')}</h1>;
}

/** Tools > Site health (PLAN 13.9). W8 builds it in P2; until then it shows its heading. */
export function SiteHealthScreen() {
  const t = useT();
  return <h1>{t('shell.screen.site_health')}</h1>;
}

/** Tools > Privacy (PLAN 13.12). W8 builds it in P2; until then it shows its heading. */
export function PrivacyScreen() {
  const t = useT();
  return <h1>{t('shell.screen.privacy')}</h1>;
}

/** Tools > Webhooks (PLAN 13.13). W8 builds it in P2; until then it shows its heading. */
export function WebhooksScreen() {
  const t = useT();
  return <h1>{t('shell.screen.webhooks')}</h1>;
}

/** Tools > Import, WordPress (WXR) import (PLAN 13.16). W8 builds it in P3; until then it shows its heading. */
export function ImportScreen() {
  const t = useT();
  return <h1>{t('shell.screen.import')}</h1>;
}

/** Tools > Export, the site export zip (PLAN 13.16). W8 builds it in P2; until then it shows its heading. */
export function ExportScreen() {
  const t = useT();
  return <h1>{t('shell.screen.export')}</h1>;
}
