import { useT } from '../../app/i18n';

/** Appearance > Site editor (PLAN 10.4). W11 builds it in P2; until then it shows its heading. */
export function SiteEditorScreen() {
  const t = useT();
  return <h1>{t('shell.screen.site_editor')}</h1>;
}
