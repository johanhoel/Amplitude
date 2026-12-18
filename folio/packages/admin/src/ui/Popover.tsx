import { autoUpdate, flip, offset, shift, size, useFloating, type Placement } from '@floating-ui/react-dom';
import {
  useEffect,
  useLayoutEffect,
  useRef,
  type AriaRole,
  type KeyboardEventHandler,
  type ReactNode,
  type RefObject,
} from 'react';
import { createPortal } from 'react-dom';
import { useLayer, usePortalContainer } from './layers';
import { focusableIn } from './Modal';
import styles from './Popover.module.css';

export type PopoverAnchor = RefObject<HTMLElement | null> | HTMLElement | null;
export type PopoverCloseReason = 'escape' | 'outside';
export type { Placement } from '@floating-ui/react-dom';

export interface PopoverProps {
  open: boolean;
  /** Escape, or a press outside the popover and its anchor. */
  onClose(reason: PopoverCloseReason): void;
  /** The element the popover sits next to; focus goes back to it when the popover closes with focus inside. */
  anchor: PopoverAnchor;
  /** Default 'bottom-start'; flips and shifts to stay in the viewport. */
  placement?: Placement;
  children?: ReactNode;
  /** 'dialog' (default) for content with controls; Menu and Combobox pass 'menu' and 'listbox'. */
  role?: AriaRole;
  /** The accessible name, when no element inside names it. */
  label?: string;
  labelledBy?: string;
  id?: string;
  className?: string;
  /** Padding around the content. Default true; menus and listboxes draw their own. */
  padded?: boolean;
  /**
   * Where focus goes when the popover opens: 'first' focusable element (the default for dialogs), the
   * 'container' itself, a given element, or nowhere (false: a combobox keeps focus in its input).
   */
  focusOnOpen?: 'first' | 'container' | false | RefObject<HTMLElement | null>;
  /** At least as wide as the anchor (combobox lists). */
  matchWidth?: boolean;
  /** Distance from the anchor in px. Default 6. */
  gap?: number;
  onKeyDown?: KeyboardEventHandler<HTMLDivElement>;
}

function resolve(anchor: PopoverAnchor): HTMLElement | null {
  if (anchor === null) return null;
  return anchor instanceof HTMLElement ? anchor : anchor.current;
}

/**
 * Floating content next to an anchor, placed with @floating-ui/react-dom. It closes on Escape (the newest open
 * layer only, layers.tsx) and on a press outside; when it closes with focus inside, focus goes back to the anchor
 * (13.11). Inside a Modal it renders into the dialog, so aria-modal keeps it reachable.
 */
export function Popover({
  open,
  onClose,
  anchor,
  placement = 'bottom-start',
  children,
  role = 'dialog',
  label,
  labelledBy,
  id,
  className,
  padded = true,
  focusOnOpen,
  matchWidth = false,
  gap = 6,
  onKeyDown,
}: PopoverProps) {
  const container = usePortalContainer();
  const floatingRef = useRef<HTMLDivElement | null>(null);
  // The latest onClose, for the listeners below (they are set up once per opening).
  const onCloseRef = useRef(onClose);
  useLayoutEffect(() => {
    onCloseRef.current = onClose;
  });

  const { refs, floatingStyles } = useFloating({
    open,
    placement,
    strategy: 'fixed',
    whileElementsMounted: autoUpdate,
    middleware: [
      offset(gap),
      flip({ padding: 8 }),
      shift({ padding: 8 }),
      matchWidth
        ? size({
            apply({ rects, elements }) {
              elements.floating.style.minWidth = `${Math.round(rects.reference.width)}px`;
            },
          })
        : null,
    ],
  });

  // The anchor may be a ref, set only once its element is in the page, so it is read after render.
  useLayoutEffect(() => {
    refs.setReference(resolve(anchor));
  }, [anchor, open, refs]);

  useLayer(open, {
    onEscape: () => {
      const target = resolve(anchor);
      onCloseRef.current('escape');
      target?.focus();
    },
  });

  // A press outside the popover and its anchor closes it; the press itself goes on to its target.
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (floatingRef.current?.contains(target)) return;
      if (resolve(anchor)?.contains(target)) return;
      onCloseRef.current('outside');
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => document.removeEventListener('pointerdown', onPointerDown, true);
  }, [open, anchor]);

  // Focus in on open; back to the anchor on close when it would otherwise be lost.
  const wantFocus = focusOnOpen ?? (role === 'dialog' ? 'first' : false);
  useLayoutEffect(() => {
    if (!open) return;
    const floating = floatingRef.current;
    if (floating && wantFocus !== false) {
      let target: HTMLElement | null | undefined;
      if (wantFocus === 'container') target = floating;
      else if (wantFocus === 'first') target = focusableIn(floating)[0] ?? floating;
      else target = wantFocus.current;
      target?.focus({ preventScroll: true });
    }
    return () => {
      const active = document.activeElement;
      const lost = active === null || active === document.body || (floating?.contains(active) ?? false);
      const target = resolve(anchor);
      if (lost && target?.isConnected) target.focus({ preventScroll: true });
    };
    // The anchor and focus target are read when the popover opens; changing them while open moves nothing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!open) return null;
  return createPortal(
    <div
      ref={(element) => {
        floatingRef.current = element;
        refs.setFloating(element);
      }}
      id={id}
      role={role}
      aria-label={label}
      aria-labelledby={labelledBy}
      tabIndex={-1}
      // Position from floating-ui: the admin CSP allows style attributes for it (14.6).
      style={floatingStyles}
      className={[styles.popover, padded ? styles.padded : '', className].filter(Boolean).join(' ')}
      onKeyDown={onKeyDown}
    >
      {children}
    </div>,
    container,
  );
}
