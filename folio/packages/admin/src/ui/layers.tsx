// Open layers (dialogs, popovers, menus, tooltips) in the order they opened (PLAN 13.11). Escape closes the newest
// one only, a dialog traps Tab only while no newer dialog is open, and a popover opened inside a dialog renders
// inside that dialog's element, so aria-modal does not hide it from screen readers.
import { createContext, useCallback, useContext, useEffect, useEffectEvent, useId, useMemo, type ReactNode } from 'react';

interface Layer {
  id: string;
  modal: boolean;
  onEscape: (() => void) | null;
}

const stack: Layer[] = [];

function onDocumentKeyDown(event: KeyboardEvent): void {
  if (event.key !== 'Escape' || event.defaultPrevented) return;
  for (let i = stack.length - 1; i >= 0; i--) {
    const layer = stack[i];
    if (!layer?.onEscape) continue;
    event.preventDefault();
    event.stopPropagation();
    layer.onEscape();
    return;
  }
}

function attach(): void {
  if (stack.length === 1) document.addEventListener('keydown', onDocumentKeyDown, true);
}

function detach(): void {
  if (stack.length === 0) document.removeEventListener('keydown', onDocumentKeyDown, true);
}

export interface LayerOptions {
  /** Called on Escape while this is the newest layer that listens for it. */
  onEscape?: () => void;
  /** A modal dialog: it traps Tab while no newer modal is open. */
  modal?: boolean;
}

export interface LayerHandle {
  /** True while this layer is the newest modal one. */
  isTopModal(): boolean;
  /** True while no newer layer is open. */
  isTop(): boolean;
}

/** Puts a layer on the stack while `open` is true. The handle keeps its identity across renders, so effects that
 * list it as a dependency (the Modal focus effect) do not rerun on every render. */
export function useLayer(open: boolean, options: LayerOptions = {}): LayerHandle {
  const id = useId();
  const escape = useEffectEvent(() => options.onEscape?.());
  const listens = options.onEscape !== undefined;
  const modal = options.modal ?? false;

  useEffect(() => {
    if (!open) return;
    const layer: Layer = { id, modal, onEscape: listens ? () => escape() : null };
    stack.push(layer);
    attach();
    return () => {
      const index = stack.indexOf(layer);
      if (index !== -1) stack.splice(index, 1);
      detach();
    };
  }, [open, id, modal, listens]);

  const isTop = useCallback(() => stack[stack.length - 1]?.id === id, [id]);
  const isTopModal = useCallback(() => {
    for (let i = stack.length - 1; i >= 0; i--) {
      if (stack[i]?.modal) return stack[i]?.id === id;
    }
    return false;
  }, [id]);
  return useMemo(() => ({ isTop, isTopModal }), [isTop, isTopModal]);
}

/** The number of open layers; tests use it to check that everything closed. */
export function openLayerCount(): number {
  return stack.length;
}

const PortalContext = createContext<HTMLElement | null>(null);

/** Floating content inside renders into `container` (a dialog) instead of document.body. */
export function PortalContainer({ container, children }: { container: HTMLElement | null; children: ReactNode }) {
  return <PortalContext value={container}>{children}</PortalContext>;
}

/** Where floating content renders: the enclosing dialog, else document.body. */
export function usePortalContainer(): HTMLElement {
  return useContext(PortalContext) ?? document.body;
}
