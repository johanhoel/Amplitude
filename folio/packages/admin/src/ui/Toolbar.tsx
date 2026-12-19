import { useCallback, useEffect, useLayoutEffect, useRef, type KeyboardEvent, type ReactNode, type Ref } from 'react';
import styles from './Toolbar.module.css';

const ITEM_SELECTOR = [
  'button:not([disabled])',
  'a[href]',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  '[data-toolbar-item]',
].join(',');

/** Keys a text field needs for itself; the toolbar leaves them alone there. */
function ownsArrows(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) return true;
  if (target instanceof HTMLInputElement) return !['button', 'checkbox', 'radio', 'submit', 'reset'].includes(target.type);
  return false;
}

export interface ToolbarProps {
  /** The toolbar's accessible name ("Block tools"). */
  label: string;
  orientation?: 'horizontal' | 'vertical';
  className?: string;
  /**
   * False takes the toolbar out of the page's Tab order: no control gets tabindex 0, and its owner moves focus
   * in with focusToolbar (the block toolbar, whose Tab stop counts as just before its block). Default true.
   */
  tabStop?: boolean;
  children: ReactNode;
  ref?: Ref<HTMLDivElement>;
}

/** Marks the control that Tab, or focusToolbar, enters the toolbar at. */
const CURRENT = 'data-toolbar-current';

/**
 * A toolbar with one tab stop (WAI-ARIA toolbar, roving tabindex): Tab enters at the control used last, the arrow
 * keys move between the controls, Home and End go to the first and last. Any button, link or input inside takes
 * part, so edit modules can add their own buttons (12.5); give a custom control `data-toolbar-item` to join.
 */
function itemsIn(root: Element | null): HTMLElement[] {
  return root ? Array.from(root.querySelectorAll<HTMLElement>(ITEM_SELECTOR)) : [];
}

/**
 * Moves focus into the toolbar: to its current control (the one used last, as Tab does), or to the first one.
 * False when it has no control.
 */
export function focusToolbar(toolbar: Element | null, at: 'current' | 'first' = 'current'): boolean {
  const list = itemsIn(toolbar);
  const target = (at === 'current' ? list.find((item) => item.hasAttribute(CURRENT)) : undefined) ?? list[0];
  if (target === undefined) return false;
  target.focus();
  return true;
}

export function Toolbar({ label, orientation = 'horizontal', className, tabStop = true, children, ref }: ToolbarProps) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const active = useRef<HTMLElement | null>(null);

  const items = (): HTMLElement[] => itemsIn(rootRef.current);
  const sync = useCallback(() => {
    const list = itemsIn(rootRef.current);
    if (list.length === 0) return;
    if (!active.current || !list.includes(active.current)) active.current = list[0] ?? null;
    for (const item of list) {
      item.tabIndex = tabStop && item === active.current ? 0 : -1;
      item.toggleAttribute(CURRENT, item === active.current);
    }
  }, [tabStop]);

  useLayoutEffect(sync);
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    // Controls that edit modules add or remove later still get the right tabindex.
    const observer = new MutationObserver(sync);
    observer.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ['disabled'] });
    return () => observer.disconnect();
  }, [sync]);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (ownsArrows(event.target)) return;
    const list = items();
    const index = list.indexOf(document.activeElement as HTMLElement);
    if (index === -1) return;
    const next = orientation === 'horizontal' ? 'ArrowRight' : 'ArrowDown';
    const prev = orientation === 'horizontal' ? 'ArrowLeft' : 'ArrowUp';
    const rtl = rootRef.current?.closest('[dir]')?.getAttribute('dir') === 'rtl' && orientation === 'horizontal';
    let target: number | null = null;
    if (event.key === next) target = rtl ? index - 1 : index + 1;
    else if (event.key === prev) target = rtl ? index + 1 : index - 1;
    else if (event.key === 'Home') target = 0;
    else if (event.key === 'End') target = list.length - 1;
    if (target === null) return;
    event.preventDefault();
    const wrapped = (target + list.length) % list.length;
    list[wrapped]?.focus();
  };

  return (
    <div
      ref={(element) => {
        rootRef.current = element;
        if (typeof ref === 'function') ref(element);
        else if (ref) ref.current = element;
      }}
      role="toolbar"
      aria-label={label}
      aria-orientation={orientation}
      className={[styles.toolbar, orientation === 'vertical' ? styles.vertical : '', className].filter(Boolean).join(' ')}
      onKeyDown={onKeyDown}
      onFocus={(event) => {
        if (event.target instanceof HTMLElement && items().includes(event.target)) {
          active.current = event.target;
          sync();
        }
      }}
    >
      {children}
    </div>
  );
}

/** A visual line between groups of toolbar controls. */
export function ToolbarSeparator() {
  return <span role="separator" className={styles.separator} />;
}
