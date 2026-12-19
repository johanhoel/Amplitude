// core/pattern-ref (PLAN 4.5, 9.6): a synced pattern. Its blocks belong to the pattern, so the canvas shows them as
// the server renders them; they are edited on the pattern's own screen.
import type { PatternRefAttrs } from '@folio/shared/blocks';
import { ServerPreview } from '../editor/canvas/ServerPreview';
import styles from './Blocks.module.css';
import { defineModule } from './common';

export const patternRefEdit = defineModule<PatternRefAttrs>({
  type: 'core/pattern-ref',
  Edit({ block, shellProps, ctx }) {
    if (block.attrs.ref === '' || block.attrs.ref === undefined) {
      return (
        <div {...shellProps}>
          <p className={styles.note}>{ctx.t('blocks.pattern-ref.empty')}</p>
        </div>
      );
    }
    return <ServerPreview block={block} shellProps={shellProps} />;
  },
});
