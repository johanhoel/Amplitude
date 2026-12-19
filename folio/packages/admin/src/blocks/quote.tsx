// core/quote (PLAN 4.5, 12.4): the quoted paragraphs and the source in a <blockquote>. The source field shows
// while the block is selected or when it has text, as the site leaves an empty <cite> out.
import type { QuoteAttrs } from '@folio/shared/blocks';
import styles from './Blocks.module.css';
import { defineModule, isActive, mod, useAttrs, useRootProps } from './common';

export const quoteEdit = defineModule<QuoteAttrs>({
  type: 'core/quote',
  Edit(p) {
    const a = useAttrs(p);
    const root = useRootProps(p, a, { class: [mod('quote', a.variant, 'default')] });
    const { RichText } = p;
    return (
      <blockquote {...root}>
        <RichText attr="body" tag="div" className={styles.quoteBody} />
        {a.cite.length > 0 || isActive(p) ? <RichText attr="cite" tag="cite" /> : null}
      </blockquote>
    );
  },
});
