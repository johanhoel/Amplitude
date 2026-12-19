import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useRef, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Button } from '../../src/ui/Button';
import { ConfirmDialog } from '../../src/ui/ConfirmDialog';
import { openLayerCount } from '../../src/ui/layers';
import { MENU_SEPARATOR, Menu, MenuButton, type MenuEntry } from '../../src/ui/Menu';
import { Modal } from '../../src/ui/Modal';
import { Popover } from '../../src/ui/Popover';
import { Tooltip } from '../../src/ui/Tooltip';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function PopoverDemo({ onClose }: { onClose?: (reason: string) => void }) {
  const anchor = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  return (
    <>
      <button ref={anchor} type="button" onClick={() => setOpen(true)}>
        Open filters
      </button>
      <button type="button">Elsewhere</button>
      <Popover
        open={open}
        anchor={anchor}
        label="Filters"
        onClose={(reason) => {
          onClose?.(reason);
          setOpen(false);
        }}
      >
        <label>
          Month <input />
        </label>
      </Popover>
    </>
  );
}

describe('Popover', () => {
  it('opens as a labeled dialog, focuses its first control and returns focus on Escape', () => {
    const onClose = vi.fn();
    render(<PopoverDemo onClose={onClose} />);
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Open filters' }));
    const dialog = screen.getByRole('dialog', { name: 'Filters' });
    expect(dialog).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByLabelText('Month'));
    fireEvent.keyDown(document.activeElement as Element, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledWith('escape');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Open filters' }));
  });

  it('closes on a press outside', () => {
    const onClose = vi.fn();
    render(<PopoverDemo onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: 'Open filters' }));
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Elsewhere' }));
    expect(onClose).toHaveBeenCalledWith('outside');
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

const ITEMS = (log: string[]): MenuEntry[] => [
  { id: 'edit', label: 'Edit', onSelect: () => log.push('edit') },
  { id: 'duplicate', label: 'Duplicate', onSelect: () => log.push('duplicate') },
  { id: 'disabled', label: 'Archive', disabled: true },
  MENU_SEPARATOR,
  { id: 'trash', label: 'Trash', danger: true, onSelect: () => log.push('trash') },
];

describe('Menu and MenuButton', () => {
  it('has the menu button attributes and opens on the first item with ArrowDown', () => {
    render(<MenuButton label="Row actions" items={ITEMS([])} />);
    const button = screen.getByRole('button', { name: 'Row actions' });
    expect(button.getAttribute('aria-haspopup')).toBe('menu');
    expect(button.getAttribute('aria-expanded')).toBe('false');
    fireEvent.keyDown(button, { key: 'ArrowDown' });
    expect(button.getAttribute('aria-expanded')).toBe('true');
    const menu = screen.getByRole('menu', { name: 'Row actions' });
    expect(button.getAttribute('aria-controls')).toBe(menu.id);
    expect(document.activeElement).toBe(screen.getByRole('menuitem', { name: 'Edit' }));
    expect(screen.getAllByRole('separator')).toHaveLength(1);
  });

  it('moves with the arrow keys, Home, End and letters, skipping disabled items', () => {
    render(<MenuButton label="Row actions" items={ITEMS([])} />);
    fireEvent.click(screen.getByRole('button', { name: 'Row actions' }));
    const item = (name: string) => screen.getByRole('menuitem', { name });
    const key = (k: string) => fireEvent.keyDown(document.activeElement as Element, { key: k });
    key('ArrowDown');
    expect(document.activeElement).toBe(item('Duplicate'));
    key('ArrowDown');
    expect(document.activeElement).toBe(item('Trash'));
    key('ArrowDown');
    expect(document.activeElement).toBe(item('Edit'));
    key('End');
    expect(document.activeElement).toBe(item('Trash'));
    key('Home');
    expect(document.activeElement).toBe(item('Edit'));
    key('d');
    expect(document.activeElement).toBe(item('Duplicate'));
    expect(item('Archive').getAttribute('aria-disabled')).toBe('true');
  });

  it('runs an item, closes and puts focus back on the button', () => {
    const log: string[] = [];
    render(<MenuButton label="Row actions" items={ITEMS(log)} />);
    const button = screen.getByRole('button', { name: 'Row actions' });
    fireEvent.click(button);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Trash' }));
    expect(log).toEqual(['trash']);
    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(button);
  });

  it('closes on Escape with focus on the button, and opens on the last item with ArrowUp', () => {
    render(<MenuButton label="Row actions" items={ITEMS([])} />);
    const button = screen.getByRole('button', { name: 'Row actions' });
    fireEvent.keyDown(button, { key: 'ArrowUp' });
    expect(document.activeElement).toBe(screen.getByRole('menuitem', { name: 'Trash' }));
    fireEvent.keyDown(document.activeElement as Element, { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(button);
  });

  it('shows checked items as menuitemcheckbox', () => {
    function Demo() {
      const anchor = useRef<HTMLButtonElement>(null);
      return (
        <>
          <button ref={anchor} type="button">
            View
          </button>
          <Menu open onClose={() => undefined} anchor={anchor} label="View" items={[{ id: 'compact', label: 'Compact rows', checked: true }]} />
        </>
      );
    }
    render(<Demo />);
    const item = screen.getByRole('menuitemcheckbox', { name: 'Compact rows' });
    expect(item.getAttribute('aria-checked')).toBe('true');
  });
});

describe('Tooltip', () => {
  it('describes its control, shows on focus and hides on Escape', () => {
    render(
      <Tooltip content="Saved 2 minutes ago">
        <button type="button">Status</button>
      </Tooltip>,
    );
    const button = screen.getByRole('button', { name: 'Status' });
    const tip = screen.getByText('Saved 2 minutes ago', { selector: '[role=tooltip]' });
    expect(button.getAttribute('aria-describedby')).toBe(tip.id);
    expect(tip.hidden).toBe(true);
    fireEvent.focus(button);
    expect(tip.hidden).toBe(false);
    fireEvent.keyDown(button, { key: 'Escape' });
    expect(tip.hidden).toBe(true);
  });

  it('shows on hover after the delay', () => {
    vi.useFakeTimers();
    render(
      <Tooltip content="More help" delayMs={300}>
        <button type="button">Help</button>
      </Tooltip>,
    );
    const tip = screen.getByText('More help', { selector: '[role=tooltip]' });
    fireEvent.mouseEnter(screen.getByRole('button', { name: 'Help' }).parentElement as Element);
    expect(tip.hidden).toBe(true);
    act(() => vi.advanceTimersByTime(300));
    expect(tip.hidden).toBe(false);
  });
});

describe('layers', () => {
  it('Escape closes only the newest layer: a menu inside a modal first, then the modal', () => {
    function Demo() {
      const [modal, setModal] = useState(true);
      return (
        <Modal open={modal} onClose={() => setModal(false)} title="Edit item">
          <MenuButton label="More" items={[{ id: 'a', label: 'Alpha' }]} />
        </Modal>
      );
    }
    render(<Demo />);
    const dialog = screen.getByRole('dialog', { name: 'Edit item' });
    fireEvent.click(screen.getByRole('button', { name: 'More' }));
    const menu = screen.getByRole('menu', { name: 'More' });
    // The menu is portalled into the dialog, so the modal's focus trap and aria-modal keep it reachable.
    expect(dialog.contains(menu)).toBe(true);
    fireEvent.keyDown(document.activeElement as Element, { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
    expect(screen.getByRole('dialog', { name: 'Edit item' })).toBeTruthy();
    fireEvent.keyDown(document.activeElement as Element, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(openLayerCount()).toBe(0);
  });
});

describe('Modal focus', () => {
  it('keeps focus in the field being typed in when the dialog re-renders', () => {
    function Demo() {
      const [alt, setAlt] = useState('');
      const [caption, setCaption] = useState('');
      return (
        <Modal open onClose={() => undefined} title="Media details">
          <label>
            Alt text <input value={alt} onChange={(event) => setAlt(event.target.value)} />
          </label>
          <label>
            Caption <input value={caption} onChange={(event) => setCaption(event.target.value)} />
          </label>
        </Modal>
      );
    }
    render(<Demo />);
    const alt = screen.getByRole('textbox', { name: 'Alt text' });
    const caption = screen.getByRole('textbox', { name: 'Caption' });
    expect(document.activeElement).toBe(alt);
    caption.focus();
    fireEvent.change(caption, { target: { value: 'M' } });
    expect(document.activeElement).toBe(caption);
    fireEvent.change(caption, { target: { value: 'Morning light' } });
    expect(document.activeElement).toBe(caption);
    expect((caption as HTMLInputElement).value).toBe('Morning light');
    expect((alt as HTMLInputElement).value).toBe('');
  });
});

describe('ConfirmDialog', () => {
  it('focuses Cancel first and runs the confirm action', () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    render(
      <>
        <Button>Before</Button>
        <ConfirmDialog open title="Delete 3 items?" confirmLabel="Delete permanently" danger onConfirm={onConfirm} onCancel={onCancel}>
          This cannot be undone.
        </ConfirmDialog>
      </>,
    );
    expect(screen.getByRole('dialog', { name: 'Delete 3 items?' })).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Cancel' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete permanently' }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });
});
