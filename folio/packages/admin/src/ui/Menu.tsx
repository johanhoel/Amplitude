import { Check, ChevronDown } from 'lucide-react';
import {
  useId,
  useRef,
  useState,
  type ComponentType,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { Button, type ButtonProps } from './Button';
import { IconButton, type IconComponentProps } from './IconButton';
import { AdminLink } from './AdminLink';
import { Popover, type Placement, type PopoverAnchor } from './Popover';
import styles from './Popover.module.css';

export interface MenuItem {
  id: string;
  /** Translated text. */
  label: string;
  onSelect?(): void;
  /** An admin path ('/edit/5'); the item is a link. */
  href?: string;
  icon?: ComponentType<IconComponentProps>;
  danger?: boolean;
  disabled?: boolean;
  /** Set for an on/off item (menuitemcheckbox). */
  checked?: boolean;
}

/** A line between groups of items. */
export const MENU_SEPARATOR = 'separator' as const;
export type MenuEntry = MenuItem | typeof MENU_SEPARATOR;

export interface MenuProps {
  open: boolean;
  /** Called on Escape, Tab, a press outside and after an item runs. */
  onClose(): void;
  anchor: PopoverAnchor;
  items: readonly MenuEntry[];
  /** The menu's accessible name (the button's text). */
  label: string;
  id?: string;
  placement?: Placement;
  /** Which item has focus when the menu opens. Default 'first'. */
  initialFocus?: 'first' | 'last';
}

function isItem(entry: MenuEntry): entry is MenuItem {
  return entry !== MENU_SEPARATOR;
}

/** The enabled item elements of a menu, in order. */
function itemElements(menu: HTMLElement | null): HTMLElement[] {
  if (!menu) return [];
  return Array.from(menu.querySelectorAll<HTMLElement>('[data-menu-item]')).filter(
    (el) => el.getAttribute('aria-disabled') !== 'true',
  );
}

/**
 * A menu of actions (WAI-ARIA menu pattern): arrow keys, Home and End move between items, a letter jumps to the
 * next item that starts with it, Enter or Space runs one, Escape and Tab close the menu with focus back on its
 * button. Opened by MenuButton, or by any control that passes itself as `anchor`.
 */
export function Menu({ open, onClose, anchor, items, label, id, placement = 'bottom-start', initialFocus = 'first' }: MenuProps) {
  const menuRef = useRef<HTMLDivElement>(null);
  const typed = useRef({ text: '', at: 0 });

  const focusAt = (index: number) => {
    const elements = itemElements(menuRef.current);
    if (elements.length === 0) return;
    const wrapped = ((index % elements.length) + elements.length) % elements.length;
    elements[wrapped]?.focus();
  };

  const returnFocus = () => {
    const target = anchor instanceof HTMLElement ? anchor : anchor?.current;
    target?.focus();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const elements = itemElements(menuRef.current);
    const current = elements.indexOf(document.activeElement as HTMLElement);
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        focusAt(current + 1);
        return;
      case 'ArrowUp':
        event.preventDefault();
        focusAt(current - 1);
        return;
      case 'Home':
        event.preventDefault();
        focusAt(0);
        return;
      case 'End':
        event.preventDefault();
        focusAt(elements.length - 1);
        return;
      case 'Tab':
        event.preventDefault();
        onClose();
        returnFocus();
        return;
      default:
        break;
    }
    if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey && event.key !== ' ') {
      const now = Date.now();
      typed.current.text = now - typed.current.at < 700 ? typed.current.text + event.key.toLowerCase() : event.key.toLowerCase();
      typed.current.at = now;
      const order = [...elements.slice(current + 1), ...elements.slice(0, current + 1)];
      const match = order.find((el) => (el.textContent ?? '').trim().toLowerCase().startsWith(typed.current.text));
      match?.focus();
    }
  };

  const run = (item: MenuItem) => {
    if (item.disabled) return;
    onClose();
    returnFocus();
    item.onSelect?.();
  };

  return (
    <Popover
      open={open}
      onClose={onClose}
      anchor={anchor}
      placement={placement}
      role="menu"
      label={label}
      id={id}
      padded={false}
      className={styles.menu}
      focusOnOpen={false}
      onKeyDown={onKeyDown}
    >
      <MenuList
        items={items}
        setMenu={(element) => {
          menuRef.current = element;
        }}
        initialFocus={initialFocus}
        onRun={run}
      />
    </Popover>
  );
}

function MenuList({
  items,
  setMenu,
  initialFocus,
  onRun,
}: {
  items: readonly MenuEntry[];
  setMenu(element: HTMLDivElement | null): void;
  initialFocus: 'first' | 'last';
  onRun(item: MenuItem): void;
}) {
  return (
    <div
      ref={(element) => {
        setMenu(element);
        if (!element) return;
        const elements = itemElements(element);
        const target = initialFocus === 'last' ? elements[elements.length - 1] : elements[0];
        if (target && !element.contains(document.activeElement)) target.focus({ preventScroll: true });
      }}
    >
      {items.map((entry, index) =>
        isItem(entry) ? (
          <MenuItemView key={entry.id} item={entry} onRun={onRun} />
        ) : (
          <div key={`sep-${index}`} role="separator" className={styles.separator} />
        ),
      )}
    </div>
  );
}

function MenuItemView({ item, onRun }: { item: MenuItem; onRun(item: MenuItem): void }) {
  const Icon = item.icon;
  const role = item.checked === undefined ? 'menuitem' : 'menuitemcheckbox';
  const className = [styles.menuItem, item.danger ? styles.menuDanger : ''].filter(Boolean).join(' ');
  const content: ReactNode = (
    <>
      {item.checked !== undefined ? (
        <span className={styles.menuCheck}>{item.checked ? <Check size={16} aria-hidden="true" focusable="false" /> : null}</span>
      ) : null}
      {Icon ? <Icon size={16} aria-hidden="true" focusable="false" /> : null}
      <span>{item.label}</span>
    </>
  );
  const common = {
    role,
    tabIndex: -1,
    className,
    'data-menu-item': '',
    'aria-disabled': item.disabled || undefined,
    'aria-checked': item.checked,
  } as const;
  if (item.href && !item.disabled) {
    return (
      <AdminLink {...common} to={item.href} onClick={() => onRun(item)}>
        {content}
      </AdminLink>
    );
  }
  return (
    <button
      {...common}
      type="button"
      onClick={() => onRun(item)}
      onKeyDown={(event) => {
        if (event.key === ' ') {
          event.preventDefault();
          onRun(item);
        }
      }}
    >
      {content}
    </button>
  );
}

function MenuButtonIcon({ icon: Icon }: { icon: ComponentType<IconComponentProps> }) {
  return <Icon size={16} aria-hidden="true" focusable="false" />;
}

export interface MenuButtonProps extends Omit<ButtonProps, 'onClick' | 'children'> {
  /** The button's text, also the menu's name. With `icon` and `iconOnly` it becomes the button's aria-label. */
  label: string;
  items: readonly MenuEntry[];
  icon?: ComponentType<IconComponentProps>;
  /** Shows only the icon (24x24 at least, 13.11). */
  iconOnly?: boolean;
  placement?: Placement;
  /** Called when the menu opens or closes. */
  onOpenChange?(open: boolean): void;
}

/**
 * A button that opens a Menu (WAI-ARIA menu button): Enter, Space and ArrowDown open it on the first item,
 * ArrowUp on the last.
 */
export function MenuButton({
  label,
  items,
  icon,
  iconOnly = false,
  placement,
  onOpenChange,
  id,
  variant,
  size,
  className,
  disabled,
  ...rest
}: MenuButtonProps) {
  const generated = useId();
  const buttonId = id ?? `fo-menubtn-${generated}`;
  const menuId = `${buttonId}-menu`;
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [focus, setFocus] = useState<'first' | 'last'>('first');

  const setOpenState = (next: boolean, at: 'first' | 'last' = 'first') => {
    setFocus(at);
    setOpen(next);
    onOpenChange?.(next);
  };

  const common = {
    id: buttonId,
    ref: buttonRef,
    disabled,
    className,
    'aria-haspopup': 'menu' as const,
    'aria-expanded': open,
    'aria-controls': open ? menuId : undefined,
    onClick: () => setOpenState(!open),
    onKeyDown: (event: KeyboardEvent<HTMLButtonElement>) => {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        setOpenState(true, event.key === 'ArrowUp' ? 'last' : 'first');
      }
    },
  };

  return (
    <>
      {icon && iconOnly ? (
        <IconButton {...rest} {...common} icon={icon} label={label} />
      ) : (
        <Button {...rest} {...common} variant={variant} size={size}>
          {icon ? <MenuButtonIcon icon={icon} /> : null}
          {label}
          <ChevronDown size={16} aria-hidden="true" focusable="false" />
        </Button>
      )}
      <Menu
        open={open}
        onClose={() => setOpenState(false)}
        anchor={buttonRef}
        items={items}
        label={label}
        id={menuId}
        placement={placement}
        initialFocus={focus}
      />
    </>
  );
}
