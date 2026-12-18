import { useT } from '../../app/i18n';

/** Appearance > Menus (PLAN 13.1). W6 builds it in P2; until then it shows its heading. */
export function MenusScreen() {
  const t = useT();
  return <h1>{t('shell.screen.menus')}</h1>;
}
