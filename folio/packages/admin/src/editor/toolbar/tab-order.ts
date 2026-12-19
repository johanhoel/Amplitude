// Where the block toolbar sits in the Tab order (PLAN 12.8). The toolbar is drawn in the canvas chrome layer, after
// the blocks, and its controls are out of the page's own Tab order. Its one Tab stop counts as directly before the
// selected block: Tab from the stop before the block goes to the toolbar and Tab from the toolbar into the block;
// Shift+Tab from the block goes to the toolbar and Shift+Tab from the toolbar to the stop before the block.
import { focusableIn } from '../../ui';

/** Where a Tab or Shift+Tab press goes instead of the browser's next stop, or null for the browser's own. */
export type ToolbarTabRoute = 'toolbar' | 'block' | 'before' | null;

function shown(element: HTMLElement): boolean {
  if (element.closest('[hidden], [inert]') !== null) return false;
  return typeof element.checkVisibility === 'function' ? element.checkVisibility() : true;
}

/** The elements Tab reaches on the page, in document order, without those inside `skip` (the chrome layer). */
export function tabStops(doc: Document, skip: Element | null): HTMLElement[] {
  return focusableIn(doc.body).filter((element) => !(skip?.contains(element) ?? false) && shown(element));
}

/** The block's first Tab stop: its root when the root takes focus, else the first stop inside it. */
function firstStopIn(block: HTMLElement): HTMLElement | null {
  if (block.tabIndex >= 0) return block;
  return focusableIn(block)[0] ?? null;
}

/** The last Tab stop before `block` in document order, outside the block and outside `skip`. */
export function stopBefore(block: HTMLElement, skip: Element | null): HTMLElement | null {
  const before = tabStops(block.ownerDocument, skip).filter(
    (element) => !block.contains(element) && (element.compareDocumentPosition(block) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0,
  );
  return before[before.length - 1] ?? null;
}

/** The Tab stop the browser moves to from `from` on Tab, leaving out `skip`, or null when that is not clear. */
function stopAfter(from: Element, skip: Element | null): HTMLElement | null {
  const doc = from.ownerDocument;
  // From the body the browser starts where the last click was, which the page cannot see.
  if (from === doc.body || from === doc.documentElement) return null;
  const stops = tabStops(doc, skip);
  const at = stops.indexOf(from as HTMLElement);
  if (at !== -1) return stops[at + 1] ?? null;
  return stops.find((element) => (from.compareDocumentPosition(element) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0) ?? null;
}

/**
 * Where Tab (or Shift+Tab with `shift`) from `target` goes while `toolbar` belongs to `block`: into the toolbar,
 * into the block, to the stop before the block, or null to leave it to the browser. `skip` is the chrome layer.
 */
export function toolbarTabRoute(target: Element, shift: boolean, block: HTMLElement, toolbar: Element, skip: Element | null): ToolbarTabRoute {
  if (toolbar.contains(target)) return shift ? 'before' : 'block';
  if (shift) return target === firstStopIn(block) ? 'toolbar' : null;
  if (block.contains(target)) return null;
  const next = stopAfter(target, skip);
  return next !== null && block.contains(next) ? 'toolbar' : null;
}
