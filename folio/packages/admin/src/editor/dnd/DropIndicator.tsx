// The drop line (PLAN 12.7): 3 px, drawn in a portal at the slot, horizontal between the children of a vertical
// container and vertical between those of a horizontal one. A refused slot shows nothing. Playwright waits for
// `[data-drop-indicator]` with the expected `data-parent` and `data-index` before it lets go (e2e/helpers/dnd.ts).
import type { Orientation } from '@folio/shared/registry';
import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { useStore } from 'zustand';
import { getChildren, useUiState } from '../store/selectors';
import styles from './Dnd.module.css';
import type { Surface } from './ids';
import type { DndRuntime } from './runtime';
import type { Rect, Slot, SlotEnv } from './slots';

/** The line's box in viewport px. */
export interface IndicatorBox {
  left: number;
  top: number;
  width: number;
  height: number;
  /** The axis of the container's children: a vertical container gets a horizontal line. */
  axis: Orientation;
}

const THICKNESS = 3;
const GAP = 2;

const overlapsY = (a: Rect, b: Rect) => a.top < b.bottom && b.top < a.bottom;

/**
 * Where the line for `slot` goes: between the children around it, before the first or after the last, and across
 * the middle of `area` (the container's drop area) when the container is empty.
 */
export function indicatorBox(slot: Slot, env: SlotEnv, area: Rect | undefined): IndicatorBox | null {
  const kids = getChildren(env.state, slot.parentId);
  const axis = env.orientation(slot.parentId);
  const beforeId = kids[slot.index - 1];
  const afterId = kids[slot.index];
  const a = beforeId === undefined ? undefined : env.rect(beforeId);
  const b = afterId === undefined ? undefined : env.rect(afterId);
  const half = THICKNESS / 2;

  if (a === undefined && b === undefined) {
    if (area === undefined) return null;
    const y = (area.top + area.bottom) / 2;
    return { left: area.left, top: y - half, width: area.right - area.left, height: THICKNESS, axis: 'vertical' };
  }

  if (axis === 'vertical') {
    const y = a !== undefined && b !== undefined ? (a.bottom + b.top) / 2 : b !== undefined ? b.top - GAP : (a as Rect).bottom + GAP;
    const boxes = [a, b].filter((r): r is Rect => r !== undefined);
    const left = Math.min(...boxes.map((r) => r.left));
    const right = Math.max(...boxes.map((r) => r.right));
    return { left, top: y - half, width: right - left, height: THICKNESS, axis };
  }

  const rtl = env.rtl === true;
  let x: number;
  let top: number;
  let bottom: number;
  if (a !== undefined && b !== undefined && overlapsY(a, b)) {
    x = rtl ? (a.left + b.right) / 2 : (a.right + b.left) / 2;
    top = Math.min(a.top, b.top);
    bottom = Math.max(a.bottom, b.bottom);
  } else if (b !== undefined) {
    // The first child, or the first on a new line.
    x = rtl ? b.right + GAP : b.left - GAP;
    top = b.top;
    bottom = b.bottom;
  } else {
    const r = a as Rect;
    x = rtl ? r.left - GAP : r.right + GAP;
    top = r.top;
    bottom = r.bottom;
  }
  return { left: x - half, top, width: THICKNESS, height: bottom - top, axis };
}

/** The slot to draw: the drag's, or a file drag's from the desktop. */
function useShownSlot(runtime: DndRuntime): { slot: Slot; surface: Surface } | null {
  const drag = useUiState((s) => s.drag);
  const file = useStore(runtime.view, (v) => v.file);
  if (drag !== null) return drag.slot === null ? null : { slot: drag.slot, surface: drag.surface };
  if (file?.slot) return { slot: file.slot, surface: 'canvas' };
  return null;
}

export function DropIndicator({ runtime }: { runtime: DndRuntime }) {
  const shown = useShownSlot(runtime);
  // A scroll or a resize empties the rect cache and moves the tick, so the line is measured again.
  useStore(runtime.view, (v) => v.tick);
  const refused = useStore(runtime.view, (v) => v.refused);
  const box =
    shown === null ? null : indicatorBox(shown.slot, runtime.env(shown.surface), runtime.dropRect(shown.surface, shown.slot.parentId));

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle(styles.refused as string, refused);
    return () => root.classList.remove(styles.refused as string);
  }, [refused]);

  if (shown === null || box === null) return null;
  return createPortal(
    <div
      aria-hidden="true"
      className={styles.indicator}
      data-drop-indicator=""
      data-parent={shown.slot.parentId}
      data-index={shown.slot.index}
      data-surface={shown.surface}
      data-axis={box.axis}
      // The line follows the slot, so its place is set per frame; the admin CSP allows style attributes (14.6).
      style={{ left: box.left, top: box.top, width: box.width, height: box.height }}
    />,
    document.body,
  );
}
