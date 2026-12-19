// core/code (PLAN 4.5): plain text in <pre><code>, typed in a monospace text area. Tab inserts two spaces;
// Escape gives focus back to the block, so Tab then leaves it (no keyboard trap, WCAG 2.1.2).
import type { CodeAttrs } from '@folio/shared/blocks';
import type { KeyboardEvent } from 'react';
import styles from './Blocks.module.css';
import { defineModule, keepKeys, useAttrs, useRootProps } from './common';

/** The language class render() writes, or none for an empty or invalid language. */
export function codeLanguageClass(language: string): string | undefined {
  return /^[a-z0-9+#-]{1,20}$/.test(language) ? `language-${language}` : undefined;
}

export const codeEdit = defineModule<CodeAttrs>({
  type: 'core/code',
  Edit(p) {
    const a = useAttrs(p);
    const root = useRootProps(p, a, { class: [a.wrap ? 'fo-code-wrap' : null] });
    const { t } = p.ctx;
    const id = p.block.id;
    const coalesce = `text:${id}:code`;
    const helpId = `fo-block-${id}-code-help`;
    const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
      if (event.key === 'Tab' && !event.shiftKey && !event.altKey && !event.ctrlKey && !event.metaKey) {
        event.preventDefault();
        const el = event.currentTarget;
        el.setRangeText('  ', el.selectionStart, el.selectionEnd, 'end');
        p.setAttrs({ code: el.value }, { coalesce });
      }
      keepKeys(event);
    };
    return (
      <pre {...root}>
        <code className={codeLanguageClass(a.language)}>
          <textarea
            className={styles.codeInput}
            value={a.code}
            rows={Math.max(1, a.code.split('\n').length)}
            maxLength={100_000}
            spellCheck={false}
            autoCapitalize="off"
            autoComplete="off"
            aria-label={t('blocks.code.label')}
            aria-describedby={helpId}
            placeholder={t('blocks.code.placeholder')}
            onChange={(event) => p.setAttrs({ code: event.target.value }, { coalesce })}
            onKeyDown={onKeyDown}
          />
          <span id={helpId} hidden>
            {t('blocks.code.help')}
          </span>
        </code>
      </pre>
    );
  },
});
