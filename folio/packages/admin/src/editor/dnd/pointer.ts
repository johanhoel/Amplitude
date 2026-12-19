// Pointer and touch sensors that never start a drag from text (PLAN 12.7 text-vs-drag). On the canvas the only
// activators are the drag handles, so selecting text in a paragraph cannot lift it; these sensors also skip a
// press that starts in a text field or an editable region, such as the rename field of a list view row.
import { PointerSensor, TouchSensor } from '@dnd-kit/core';

/** True when a press on `target` is meant for text: a field, an editable region or a contenteditable element. */
export function startsOnText(target: EventTarget | null): boolean {
  const el = target as Element | null;
  if (el === null || typeof el.closest !== 'function') return false;
  return el.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])') !== null;
}

const pointerDown = PointerSensor.activators[0];
const touchStart = TouchSensor.activators[0];

export class FolioPointerSensor extends PointerSensor {
  static override activators: typeof PointerSensor.activators = [
    {
      eventName: 'onPointerDown',
      handler: (event, options) => {
        if (pointerDown === undefined || startsOnText(event.nativeEvent.target)) return false;
        return pointerDown.handler(event, options);
      },
    },
  ];
}

export class FolioTouchSensor extends TouchSensor {
  static override activators: typeof TouchSensor.activators = [
    {
      eventName: 'onTouchStart',
      handler: (event, options) => {
        if (touchStart === undefined || startsOnText(event.nativeEvent.target)) return false;
        return touchStart.handler(event, options);
      },
    },
  ];
}
