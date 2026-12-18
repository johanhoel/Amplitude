import { useT } from '../../app/i18n';

/** Appearance > Templates (PLAN 10.2). W11 builds it in P3; until then it shows its heading. */
export function TemplatesScreen() {
  const t = useT();
  return <h1>{t('shell.screen.templates')}</h1>;
}
