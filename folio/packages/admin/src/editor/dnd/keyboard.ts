// The keyboard drag path (PLAN 12.7, 13.11): the only one there is. Space on a block's drag handle or a list view
// row lifts the block, the up and down arrows step through the valid slots in document order (listSlots in
// slots.ts, entering and leaving containers), Space or Enter drops and Escape cancels. The sensor moves no
// pointer: each arrow asks the editor (options.step) for the next slot and moves the drag chip there.
import type { Activators, SensorInstance, SensorProps, Translate } from '@dnd-kit/core';
import type { KeyboardEvent as ReactKeyboardEvent } from 'react';

export interface FolioKeyboardOptions {
  /**
   * Moves the lifted blocks one valid slot up (-1) or down (1). Returns the drag offset that puts the chip at the
   * new slot, or null when there is no slot that way.
   */
  step(direction: -1 | 1): Translate | null;
}

/** True for the key that lifts a block: Space. */
export function isLiftKey(event: Pick<KeyboardEvent, 'key' | 'code'>): boolean {
  return event.code === 'Space' || event.key === ' ';
}

/** What a key does while a block is lifted. */
export function keyboardDragAction(
  event: Pick<KeyboardEvent, 'key' | 'code' | 'altKey' | 'ctrlKey' | 'metaKey'>,
): 'drop' | 'cancel' | 'up' | 'down' | 'hold' | null {
  if (event.altKey || event.ctrlKey || event.metaKey) return null;
  if (isLiftKey(event) || event.key === 'Enter') return 'drop';
  switch (event.key) {
    case 'Escape':
      return 'cancel';
    case 'ArrowUp':
    case 'ArrowLeft':
      return 'up';
    case 'ArrowDown':
    case 'ArrowRight':
      return 'down';
    case 'Tab':
      // Focus stays where it is until the drop or the cancel.
      return 'hold';
    default:
      return null;
  }
}

/** The dnd-kit sensor of the keyboard path. */
export class FolioKeyboardSensor implements SensorInstance {
  autoScrollEnabled = false;
  private readonly props: SensorProps<FolioKeyboardOptions>;
  private readonly win: Window;
  private finished = false;

  constructor(props: SensorProps<FolioKeyboardOptions>) {
    this.props = props;
    const target = props.event.target as Node | null;
    this.win = target?.ownerDocument?.defaultView ?? window;
    this.onKeyDown = this.onKeyDown.bind(this);
    this.onAbort = this.onAbort.bind(this);
    props.onStart({ x: 0, y: 0 });
    this.win.addEventListener('resize', this.onAbort);
    this.win.document.addEventListener('visibilitychange', this.onAbort);
    // Listen from the lift on: a key pressed while the page is still busy with the lift arrives before any timer
    // would fire, and must not be lost. onKeyDown skips the lifting key itself and its repeats.
    this.win.addEventListener('keydown', this.onKeyDown, true);
  }

  static activators: Activators<FolioKeyboardOptions> = [
    {
      eventName: 'onKeyDown',
      handler: (event: ReactKeyboardEvent, _options, { active }) => {
        const native = event.nativeEvent;
        if (!isLiftKey(native) || native.repeat || native.altKey || native.ctrlKey || native.metaKey || native.shiftKey) {
          return false;
        }
        const activator = active.activatorNode.current;
        if (activator !== null && event.target !== activator) return false;
        event.preventDefault();
        return true;
      },
    },
  ];

  private onKeyDown(event: KeyboardEvent): void {
    // The key that lifted the block must not drop it again, not even when it is held down and repeats.
    if (event === this.props.event) return;
    const action = keyboardDragAction(event);
    if (action === null) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.repeat && action === 'drop') return;
    switch (action) {
      case 'drop':
        this.finish();
        this.props.onEnd();
        return;
      case 'cancel':
        this.finish();
        this.props.onCancel();
        return;
      case 'up':
      case 'down': {
        const to = this.props.options.step(action === 'up' ? -1 : 1);
        if (to !== null) this.props.onMove(to);
        return;
      }
      default:
        return;
    }
  }

  private onAbort(): void {
    if (this.finished) return;
    this.finish();
    this.props.onCancel();
  }

  private finish(): void {
    this.finished = true;
    this.win.removeEventListener('keydown', this.onKeyDown, true);
    this.win.removeEventListener('resize', this.onAbort);
    this.win.document.removeEventListener('visibilitychange', this.onAbort);
  }
}
