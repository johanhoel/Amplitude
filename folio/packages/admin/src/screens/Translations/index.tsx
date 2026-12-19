import { useT } from '../../app/i18n';

/** Translations (PLAN 11.2). W12 builds it in P3; until then it shows its heading. */
export function TranslationsScreen() {
  const t = useT();
  return <h1>{t('shell.screen.translations')}</h1>;
}
