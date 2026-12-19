// The editor's short notices (PLAN 12.3: a refused insert or move "refuses with a toast"; 12.4: pasted images to
// upload). Each one is shown at the bottom of the canvas and said once in the shell's live region.
import { X } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { useT, type Translate } from '../../app/i18n';
import { useAnnounce } from '../../ui/LiveRegion';
import { useEditor } from '../store/context';
import { useUiState } from '../store/selectors';
import type { EditorNotice } from '../store/ui-store';
import styles from './Canvas.module.css';

export const NOTICE_MS = 6000;

/** The text of a notice in the admin language, block titles translated first. */
export function noticeText(t: Translate, notice: EditorNotice): string {
  const vars: Record<string, string | number> = { ...notice.vars };
  for (const [name, key] of Object.entries(notice.keyVars ?? {})) vars[name] = t(key);
  return t(notice.key, vars);
}

export function Notices() {
  const editor = useEditor();
  const t = useT();
  const announce = useAnnounce();
  const notices = useUiState((s) => s.notices);
  const said = useRef(new Set<number>());

  useEffect(() => {
    const timers: ReturnType<typeof setTimeout>[] = [];
    for (const notice of notices) {
      if (!said.current.has(notice.id)) {
        said.current.add(notice.id);
        announce(noticeText(t, notice), notice.level === 'error' ? 'assertive' : 'polite');
      }
      timers.push(setTimeout(() => editor.ui.getState().dismissNotice(notice.id), NOTICE_MS));
    }
    return () => {
      for (const timer of timers) clearTimeout(timer);
    };
  }, [notices, announce, t, editor]);

  if (notices.length === 0) return null;
  return (
    <div className={styles.notices} data-fo-chrome="notices">
      {notices.map((notice) => (
        <div key={notice.id} className={notice.level === 'error' ? `${styles.notice} ${styles.noticeError}` : styles.notice}>
          <span>{noticeText(t, notice)}</span>
          <button
            type="button"
            className={styles.chromeButton}
            aria-label={t('editor.notice.dismiss')}
            title={t('editor.notice.dismiss')}
            onClick={() => editor.ui.getState().dismissNotice(notice.id)}
          >
            <X size={16} aria-hidden="true" focusable="false" />
          </button>
        </div>
      ))}
    </div>
  );
}
