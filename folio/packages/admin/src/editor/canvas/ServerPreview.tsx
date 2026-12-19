// A block the server renders (PLAN 12.6): plugin leaf blocks and core dynamic blocks such as post-list. It posts
// {block, postId, lang} to POST /api/v1/blocks/render 400 ms after the last attribute change, caches the answer by
// a hash of type and attributes, and shows the HTML in a sandboxed frame without scripts, sized to its content.
// A transparent overlay above the frame takes clicks, selection and drag. When the server renders nothing, a short
// note stands in for the frame, so the block can still be seen and selected. Until the server serves block
// previews (editor/features.ts) no request is made, and a note says the block shows on the site.
import { escapeHtml } from '@folio/shared/render';
import type { Block } from '@folio/shared/schema';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useStore } from 'zustand';
import { api } from '../../app/api';
import { useT } from '../../app/i18n';
import type { ShellProps } from '../api';
import { refusedAsNotImplemented, useFeature } from '../features';
import { useEditor } from '../store/context';
import { toBlock, useDocState } from '../store/selectors';
import { blockTitleKey } from './BlockShell';
import styles from './Canvas.module.css';

export const PREVIEW_DEBOUNCE_MS = 400;

/** POST /api/v1/blocks/render (7.4). */
export interface BlockRenderResponse {
  html: string;
  styles: string[];
}

function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
  if (typeof value === 'object' && value !== null) {
    return `{${Object.keys(value)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stable((value as Record<string, unknown>)[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

/** FNV-1a over the type, language and attributes (key order ignored): the cache key of a preview. */
export function previewHash(block: Pick<Block, 'type' | 'attrs' | 'inner'>, lang: string): string {
  const input = `${block.type}\u0000${lang}\u0000${stable(block.attrs)}\u0000${stable(block.inner ?? null)}`;
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return `${block.type}:${(h >>> 0).toString(16)}:${input.length}`;
}

const cache = new Map<string, BlockRenderResponse>();
const CACHE_MAX = 200;

function remember(key: string, value: BlockRenderResponse): void {
  cache.set(key, value);
  if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value as string);
}

/** The frame document: the content stylesheets, then the block's HTML inside .fo-content. */
export function previewDocument(html: string, stylesheets: readonly string[], lang: string): string {
  const links = stylesheets.map((href) => `<link rel="stylesheet" href="${escapeHtml(href)}">`).join('');
  return `<!DOCTYPE html><html lang="${escapeHtml(lang)}"><head><meta charset="utf-8">${links}</head><body class="fo-preview-body"><div class="fo-content">${html}</div></body></html>`;
}

export interface ServerPreviewProps {
  block: Omit<Block, 'inner'>;
  /** The block's shell props, when the preview is the block's root (plugin blocks). */
  shellProps?: ShellProps;
  className?: string;
  /** Shown when the server renders nothing; default a note that the block has nothing to show yet. */
  empty?: ReactNode;
}

export function ServerPreview({ block, shellProps, className, empty }: ServerPreviewProps) {
  const editor = useEditor();
  const t = useT();
  const lang = useDocState((s) => s.lang);
  const postId = useDocState((s) => s.postId);
  const contentStyles = useStore(editor.env, (s) => s.styles);
  const full = toBlock(editor.doc.getState(), block.id) ?? block;
  const key = previewHash(full, lang);
  // The last answer from the server; a cached answer for the current key wins over it.
  const [result, setResult] = useState<{ key: string; value: BlockRenderResponse | null; failed: boolean }>({
    key: '',
    value: null,
    failed: false,
  });
  const frame = useRef<HTMLIFrameElement>(null);
  const available = useFeature('blockRender');
  const [refused, setRefused] = useState(false);

  useEffect(() => {
    if (!available || cache.has(key)) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      const current = toBlock(editor.doc.getState(), block.id);
      if (current === undefined) return;
      api
        .post<BlockRenderResponse>('/blocks/render', { block: current, postId: postId ?? undefined, lang }, { signal: controller.signal })
        .then((value) => {
          remember(key, value);
          setResult({ key, value, failed: false });
        })
        .catch((error: unknown) => {
          if (controller.signal.aborted) return;
          if (refusedAsNotImplemented('blockRender', error)) setRefused(true);
          else setResult((r) => ({ key, value: r.value, failed: true }));
        });
    }, PREVIEW_DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [available, key, editor, block.id, postId, lang]);

  const cached = cache.get(key);
  // While a new preview loads, the last one stays on screen.
  const value = cached ?? result.value;
  const failed = cached === undefined && result.key === key && result.failed;
  const isEmpty = value !== null && value.html.trim() === '';
  const srcDoc = value === null || isEmpty ? null : previewDocument(value.html, [...contentStyles, ...value.styles], lang);

  useEffect(() => {
    const el = frame.current;
    if (el === null || srcDoc === null) return;
    let observer: ResizeObserver | null = null;
    const fit = () => {
      const body = el.contentDocument?.documentElement;
      if (body) el.style.height = `${Math.ceil(body.scrollHeight)}px`;
    };
    const onLoad = () => {
      fit();
      const root = el.contentDocument?.documentElement;
      if (root && typeof ResizeObserver !== 'undefined') {
        observer = new ResizeObserver(fit);
        observer.observe(root);
      }
    };
    el.addEventListener('load', onLoad);
    return () => {
      el.removeEventListener('load', onLoad);
      observer?.disconnect();
    };
  }, [srcDoc]);

  const title = t(blockTitleKey(editor, block.type));
  const classes = [styles.preview, shellProps?.className, className].filter(Boolean).join(' ');
  if (!available || refused) {
    return (
      <div {...shellProps} className={classes} data-fo-preview={block.type}>
        <p className={styles.previewStatus}>{t('editor.preview.unavailable', { block: title })}</p>
        <div className={styles.previewOverlay} aria-hidden="true" />
      </div>
    );
  }
  return (
    <div {...shellProps} className={classes} data-fo-preview={block.type}>
      {srcDoc !== null ? (
        <iframe
          ref={frame}
          className={styles.previewFrame}
          sandbox="allow-same-origin"
          srcDoc={srcDoc}
          title={t('editor.preview.frame', { block: title })}
          tabIndex={-1}
          aria-hidden="true"
        />
      ) : null}
      {value === null ? (
        <p className={styles.previewStatus}>{failed ? t('editor.preview.failed', { block: title }) : t('editor.preview.loading', { block: title })}</p>
      ) : isEmpty ? (
        (empty ?? <p className={styles.previewStatus}>{t('editor.preview.empty', { block: title })}</p>)
      ) : null}
      <div className={styles.previewOverlay} aria-hidden="true" />
    </div>
  );
}
