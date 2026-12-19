import { X } from 'lucide-react';
import { useEffect, useId, useRef, useState, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { useT } from '../app/i18n';
import { IconButton } from './IconButton';
import { PortalContainer, useLayer, usePortalContainer } from './layers';
import styles from './Modal.module.css';

const FOCUSABLE = [
  'a[href]',
  'area[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  'iframe',
  'audio[controls]',
  'video[controls]',
  '[contenteditable]:not([contenteditable="false"])',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

/** The elements inside `root` that Tab can reach, in document order. */
export function focusableIn(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
    (el) => !el.hasAttribute('inert') && el.getAttribute('aria-hidden') !== 'true' && el.tabIndex >= 0,
  );
}

export interface ModalProps {
  open: boolean;
  /** Called on Escape, the close button and a click on the backdrop. */
  onClose: () => void;
  title: ReactNode;
  children?: ReactNode;
  /** Buttons at the bottom (Cancel, Save). */
  footer?: ReactNode;
  /** The element that gets focus when the dialog opens; default the first focusable one in the body. */
  initialFocus?: RefObject<HTMLElement | null>;
  size?: 'normal' | 'large';
  /** False keeps the dialog open on a backdrop click (a form with unsaved input). Default true. */
  closeOnBackdrop?: boolean;
  className?: string;
}

/**
 * A modal dialog (PLAN 13.11): it traps focus, closes on Escape, and gives focus back to the control that had it
 * when the dialog opened.
 */
export function Modal({
  open,
  onClose,
  title,
  children,
  footer,
  initialFocus,
  size = 'normal',
  closeOnBackdrop = true,
  className,
}: ModalProps) {
  const t = useT();
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const [dialog, setDialog] = useState<HTMLDivElement | null>(null);
  const portal = usePortalContainer();
  const layer = useLayer(open, { modal: true, onEscape: onClose });

  useEffect(() => {
    if (!open) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const root = dialogRef.current;
    const target = initialFocus?.current ?? (bodyRef.current ? focusableIn(bodyRef.current)[0] : undefined) ?? root;
    target?.focus();

    // Tab stays inside the newest open dialog.
    const onKeyDown = (event: KeyboardEvent) => {
      if (!root || event.key !== 'Tab' || !layer.isTopModal()) return;
      const items = focusableIn(root);
      const first = items[0];
      const last = items[items.length - 1];
      if (!first || !last) {
        event.preventDefault();
        root.focus();
        return;
      }
      const active = document.activeElement;
      if (event.shiftKey && (active === first || !root.contains(active))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (active === last || !root.contains(active))) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('keydown', onKeyDown, true);
      if (opener?.isConnected) opener.focus();
    };
  }, [open, initialFocus, layer]);

  if (!open) return null;
  return createPortal(
    <div
      className={styles.backdrop}
      onMouseDown={(event) => {
        if (closeOnBackdrop && event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={(element) => {
          dialogRef.current = element;
          setDialog(element);
        }}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={[styles.dialog, size === 'large' ? styles.large : '', className].filter(Boolean).join(' ')}
      >
        <PortalContainer container={dialog}>
          <div className={styles.header}>
            <h2 className={styles.title} id={titleId}>
              {title}
            </h2>
            <IconButton icon={X} label={t('shell.dialog.close')} onClick={onClose} />
          </div>
          <div className={styles.body} ref={bodyRef}>
            {children}
          </div>
          {footer ? <div className={styles.footer}>{footer}</div> : null}
        </PortalContainer>
      </div>
    </div>,
    portal,
  );
}
