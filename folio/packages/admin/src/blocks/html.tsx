// core/html (PLAN 4.5, 4.8, 12.6): stored markup, typed in a monospace text area (Tab inserts two spaces, Escape
// gives focus back to the block). Preview shows the markup in a sandboxed frame without scripts: as written for
// users with unfiltered_html, else as POST /api/v1/sanitize returns it, which is what the site will show.
import type { HtmlAttrs } from '@folio/shared/blocks';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { useStore } from 'zustand';
import { api } from '../app/api';
import { useT } from '../app/i18n';
import type { BlockEditProps } from '../editor/api';
import { previewDocument } from '../editor/canvas/ServerPreview';
import { useEditor } from '../editor/store/context';
import { Button } from '../ui';
import styles from './Blocks.module.css';
import { defineModule, keepKeys, useAttrs, useRootProps } from './common';

const SANITIZE_DELAY_MS = 300;

function HtmlPreview({ markup, raw, lang, title }: { markup: string; raw: boolean; lang: string; title: string }) {
  const editor = useEditor();
  const t = useT();
  const contentStyles = useStore(editor.env, (s) => s.styles);
  const frame = useRef<HTMLIFrameElement>(null);
  const [clean, setClean] = useState<{ source: string; html: string } | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (raw) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      api
        .post<{ html: string }>('/sanitize', { html: markup }, { signal: controller.signal })
        .then((answer) => {
          setFailed(false);
          setClean({ source: markup, html: answer.html });
        })
        .catch(() => {
          if (!controller.signal.aborted) setFailed(true);
        });
    }, SANITIZE_DELAY_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [markup, raw]);

  const shown = raw ? markup : clean?.source === markup ? clean.html : null;
  const srcDoc = shown === null ? null : previewDocument(shown, contentStyles, lang);

  useEffect(() => {
    const el = frame.current;
    if (el === null) return;
    const fit = () => {
      const root = el.contentDocument?.documentElement;
      if (root) el.style.height = `${Math.ceil(root.scrollHeight)}px`;
    };
    el.addEventListener('load', fit);
    return () => el.removeEventListener('load', fit);
  }, [srcDoc]);

  if (srcDoc === null) {
    return (
      <p className={styles.htmlNote} role="status">
        {t(failed ? 'blocks.html.preview_failed' : 'blocks.html.preview_loading')}
      </p>
    );
  }
  return <iframe ref={frame} className={styles.htmlFrame} sandbox="allow-same-origin" srcDoc={srcDoc} title={title} />;
}

function HtmlEdit(p: BlockEditProps<HtmlAttrs>) {
  const a = useAttrs(p);
  const root = useRootProps(p, a);
  const [preview, setPreview] = useState(false);
  const { t } = p.ctx;
  const id = p.block.id;
  const coalesce = `text:${id}:html`;
  const unfiltered = p.ctx.can('unfiltered_html');
  const noteId = `fo-block-${id}-html-note`;
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Tab' && !event.shiftKey && !event.altKey && !event.ctrlKey && !event.metaKey) {
      event.preventDefault();
      const el = event.currentTarget;
      el.setRangeText('  ', el.selectionStart, el.selectionEnd, 'end');
      p.setAttrs({ html: el.value }, { coalesce });
    }
  };
  return (
    <div {...root}>
      <div className={styles.htmlEditor} onKeyDown={keepKeys}>
        <div className={styles.htmlBar}>
          <p id={noteId} className={styles.htmlNote}>
            {t(unfiltered ? 'blocks.html.help' : 'blocks.html.filtered_note')}
          </p>
          <Button size="small" aria-pressed={preview} onClick={() => setPreview((v) => !v)}>
            {t('blocks.html.preview')}
          </Button>
        </div>
        {preview ? (
          <HtmlPreview markup={a.html} raw={unfiltered} lang={p.ctx.lang} title={t('blocks.html.preview_frame')} />
        ) : (
          <textarea
            className={styles.htmlInput}
            value={a.html}
            maxLength={200_000}
            spellCheck={false}
            autoCapitalize="off"
            autoComplete="off"
            aria-label={t('blocks.html.label')}
            aria-describedby={noteId}
            placeholder={t('blocks.html.placeholder')}
            onChange={(event) => p.setAttrs({ html: event.target.value }, { coalesce })}
            onKeyDown={onKeyDown}
          />
        )}
      </div>
    </div>
  );
}

export const htmlEdit = defineModule<HtmlAttrs>({
  type: 'core/html',
  Edit(p) {
    return <HtmlEdit {...p} />;
  },
});
