import { CircleCheck, CircleExclamationPoint, Info, TriangleExclamationPoint, X } from 'lucide-react';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useT } from '../app/i18n';
import { IconButton } from './IconButton';
import { useAnnounce } from './LiveRegion';
import type { NoticeLevel } from './Notice';
import styles from './Toast.module.css';

export interface ToastAction {
  /** Translated text ("Undo", "View"). */
  label: string;
  onClick(): void;
}

export interface ToastOptions {
  /** Translated text. */
  message: string;
  level?: NoticeLevel;
  action?: ToastAction;
  /**
   * Milliseconds before it goes; null keeps it until dismissed. Default 6000, and null for errors and for toasts
   * with an action, so nobody has to catch them in time (WCAG 2.2.1).
   */
  timeoutMs?: number | null;
}

interface ToastEntry extends Required<Pick<ToastOptions, 'message' | 'level'>> {
  id: number;
  action: ToastAction | undefined;
  timeoutMs: number | null;
}

export interface ToastApi {
  /** Shows a toast and says its text in the live region (errors assertively). Returns its id. */
  show(options: ToastOptions | string): number;
  dismiss(id: number): void;
}

const ToastContext = createContext<ToastApi | null>(null);
const ListContext = createContext<{ toasts: readonly ToastEntry[]; dismiss(id: number): void }>({
  toasts: [],
  dismiss: () => undefined,
});

/** At most this many toasts show at once; the oldest goes first. */
const MAX_TOASTS = 3;
const DEFAULT_TIMEOUT_MS = 6000;

/**
 * Holds the toasts of the shell (13.1 "a toast area"). It must sit inside AnnouncerProvider: every toast is also
 * said through the live region, since the toast area itself is not a live region (13.11).
 */
export function ToastProvider({ children }: { children: ReactNode }) {
  const announce = useAnnounce();
  const [toasts, setToasts] = useState<ToastEntry[]>([]);
  const next = useRef(1);

  const dismiss = useCallback((id: number) => setToasts((list) => list.filter((toast) => toast.id !== id)), []);
  const show = useCallback(
    (options: ToastOptions | string) => {
      const o = typeof options === 'string' ? { message: options } : options;
      const level = o.level ?? 'info';
      const sticky = level === 'error' || o.action !== undefined;
      const entry: ToastEntry = {
        id: next.current++,
        message: o.message,
        level,
        action: o.action,
        timeoutMs: o.timeoutMs !== undefined ? o.timeoutMs : sticky ? null : DEFAULT_TIMEOUT_MS,
      };
      setToasts((list) => [...list, entry].slice(-MAX_TOASTS));
      announce(o.message, level === 'error' ? 'assertive' : 'polite');
      return entry.id;
    },
    [announce],
  );

  const api = useMemo<ToastApi>(() => ({ show, dismiss }), [show, dismiss]);
  const list = useMemo(() => ({ toasts, dismiss }), [toasts, dismiss]);
  return (
    <ToastContext value={api}>
      <ListContext value={list}>{children}</ListContext>
    </ToastContext>
  );
}

/** The toast API. Outside a ToastProvider (a test, a plugin module page) it only announces through the live region. */
export function useToast(): ToastApi {
  const api = useContext(ToastContext);
  const announce = useAnnounce();
  return useMemo(
    () =>
      api ?? {
        show: (options) => {
          const o = typeof options === 'string' ? { message: options } : options;
          announce(o.message, o.level === 'error' ? 'assertive' : 'polite');
          return 0;
        },
        dismiss: () => undefined,
      },
    [api, announce],
  );
}

const icons = { info: Info, success: CircleCheck, warning: TriangleExclamationPoint, error: CircleExclamationPoint } as const;

function ToastView({ toast, dismiss }: { toast: ToastEntry; dismiss(id: number): void }) {
  const t = useT();
  const [paused, setPaused] = useState(false);
  const Icon = icons[toast.level];

  const onDismiss = () => dismiss(toast.id);

  useEffect(() => {
    if (toast.timeoutMs === null || paused) return;
    const timer = setTimeout(() => dismiss(toast.id), toast.timeoutMs);
    return () => clearTimeout(timer);
  }, [toast.id, toast.timeoutMs, paused, dismiss]);

  // i18n-keys: shell.notice.info shell.notice.success shell.notice.warning shell.notice.error
  return (
    <li
      className={[styles.toast, styles[toast.level]].join(' ')}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setPaused(false);
      }}
    >
      <Icon className={styles.icon} size={20} aria-hidden="true" focusable="false" />
      <p className={styles.message}>
        <span className="fo-visually-hidden">{t(`shell.notice.${toast.level}`)}: </span>
        {toast.message}
      </p>
      {toast.action ? (
        <button
          type="button"
          className={styles.action}
          onClick={() => {
            toast.action?.onClick();
            onDismiss();
          }}
        >
          {toast.action.label}
        </button>
      ) : null}
      <IconButton icon={X} label={t('shell.toast.dismiss')} className={styles.close} onClick={onDismiss} />
    </li>
  );
}

/**
 * The toast area at the bottom of the shell: a labelled region, so a keyboard user can reach a toast's action.
 * Toasts pause while hovered or focused.
 */
export function ToastArea() {
  const t = useT();
  const { toasts, dismiss } = useContext(ListContext);
  return (
    <section className={styles.area} aria-label={t('shell.toast.region')}>
      {toasts.length > 0 ? (
        <ol className={styles.list}>
          {toasts.map((toast) => (
            <ToastView key={toast.id} toast={toast} dismiss={dismiss} />
          ))}
        </ol>
      ) : null}
    </section>
  );
}
