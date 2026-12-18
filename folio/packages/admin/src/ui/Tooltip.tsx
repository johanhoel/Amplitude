import { autoUpdate, flip, offset, shift, useFloating, type Placement } from '@floating-ui/react-dom';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useLayer, usePortalContainer } from './layers';
import styles from './Popover.module.css';

/** How long a tooltip stays after the pointer leaves, so the pointer can cross the gap onto the tooltip. */
const LEAVE_GRACE_MS = 150;

export interface TooltipProps {
  /** Translated text. */
  content: string;
  /** The control the tooltip describes. */
  children: ReactNode;
  placement?: Placement;
  /** Milliseconds before it shows on hover. Keyboard focus shows it at once. Default 500. */
  delayMs?: number;
  /**
   * False: only keyboard focus shows it, and the pointer passes through it to whatever lies below. For places
   * where a bubble would sit over the controls next to its own. Default true.
   */
  showOnHover?: boolean;
}

/**
 * A short text that shows while the pointer rests on, or keyboard focus is in, the wrapped control (WCAG 1.4.13:
 * it stays while hovered and Escape hides it). The text is also linked to the control with aria-describedby, so
 * screen readers read it. Icon buttons need no Tooltip: IconButton's label already shows as their title.
 */
export function Tooltip({ content, children, placement = 'top', delayMs = 500, showOnHover = true }: TooltipProps) {
  const id = useId();
  const tipId = `fo-tip-${id}`;
  const wrapRef = useRef<HTMLSpanElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // A mouse press or a tap focuses the control too. That focus is not a keyboard visit: the hover delay applies,
  // and the bubble goes when the pointer leaves.
  const pressed = useRef(false);
  // Focus from the keyboard keeps the bubble up until focus moves on, whatever the pointer does (WCAG 1.4.13).
  const keyboardFocus = useRef(false);
  const [open, setOpen] = useState(false);
  const container = usePortalContainer();
  const { refs, floatingStyles } = useFloating({
    open,
    placement,
    strategy: 'fixed',
    // Positions are kept up to date only while the tooltip shows.
    ...(open ? { whileElementsMounted: autoUpdate } : {}),
    middleware: [offset(6), flip({ padding: 8 }), shift({ padding: 8 })],
  });
  useLayer(open, { onEscape: () => setOpen(false) });

  // Link the tooltip to the first focusable element inside, without wrapping it in a second focus stop.
  useEffect(() => {
    const target = wrapRef.current?.querySelector<HTMLElement>('a, button, input, select, textarea, [tabindex]');
    if (!target) return;
    const before = target.getAttribute('aria-describedby');
    const ids = new Set((before ?? '').split(/\s+/).filter(Boolean));
    ids.add(tipId);
    target.setAttribute('aria-describedby', [...ids].join(' '));
    return () => {
      if (before === null) target.removeAttribute('aria-describedby');
      else target.setAttribute('aria-describedby', before);
    };
  }, [tipId]);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  const show = (wait: number) => {
    if (timer.current) clearTimeout(timer.current);
    if (wait === 0) setOpen(true);
    else timer.current = setTimeout(() => setOpen(true), wait);
  };
  const hide = () => {
    if (timer.current) clearTimeout(timer.current);
    setOpen(false);
  };
  const hideSoon = () => {
    if (timer.current) clearTimeout(timer.current);
    if (keyboardFocus.current) return;
    timer.current = setTimeout(() => setOpen(false), LEAVE_GRACE_MS);
  };
  const onFocus = () => {
    if (pressed.current) {
      pressed.current = false;
      return;
    }
    keyboardFocus.current = true;
    show(0);
  };
  const onBlur = () => {
    pressed.current = false;
    keyboardFocus.current = false;
    hide();
  };

  return (
    <span
      ref={(element) => {
        wrapRef.current = element;
        refs.setReference(element);
      }}
      className={styles.tooltipAnchor}
      onMouseEnter={showOnHover ? () => show(delayMs) : undefined}
      onMouseLeave={showOnHover ? hideSoon : undefined}
      onMouseDown={() => {
        pressed.current = true;
      }}
      onClick={() => {
        pressed.current = false;
      }}
      onFocus={onFocus}
      onBlur={onBlur}
    >
      {children}
      {/* Always in the DOM, so aria-describedby has text to point at; shown only while open. */}
      {createPortal(
        <div
          ref={(element) => refs.setFloating(element)}
          id={tipId}
          role="tooltip"
          hidden={!open}
          style={open ? (showOnHover ? floatingStyles : { ...floatingStyles, pointerEvents: 'none' }) : undefined}
          className={styles.tooltip}
          onMouseEnter={showOnHover ? () => show(0) : undefined}
          onMouseLeave={showOnHover ? hideSoon : undefined}
        >
          {content}
        </div>,
        container,
      )}
    </span>
  );
}
