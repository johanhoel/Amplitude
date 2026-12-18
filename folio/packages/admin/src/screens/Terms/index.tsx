import { useT } from '../../app/i18n';

/** Categories, tags and plugin taxonomies (PLAN 13.1). W4 builds it in P2; until then it shows its heading. */
export function TermsScreen() {
  const t = useT();
  return <h1>{t('shell.screen.terms')}</h1>;
}
