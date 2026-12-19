import { useT } from '../../app/i18n';

/** Appearance > Themes (PLAN 13.1). W6 builds it in P2; until then it shows its heading. */
export function ThemesScreen() {
  const t = useT();
  return <h1>{t('shell.screen.themes')}</h1>;
}
