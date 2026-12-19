import type { Placement } from '@floating-ui/react-dom';
import type { AdminMenuItem } from '@folio/shared/hooks';
import { useCallback, useEffect, useEffectEvent, useSyncExternalStore, type ReactElement } from 'react';
import { Link, useLocation, type Location } from 'react-router';
import { iconFor } from '../ui/icons';
import { Tooltip } from '../ui/Tooltip';
import { useI18n } from './i18n';
import { routerPath } from './menu';
import styles from './Shell.module.css';

/** Query keys that tell two menu entries with the same path apart (/posts/new and /posts/new?type=page). */
const DISTINCT_PARAMS = ['type'] as const;

/** How long the pointer rests on an entry before its help bubble shows. Keyboard focus shows it at once. */
export const MENU_HELP_DELAY_MS = 400;

/** Under 782 px the menu is a drawer behind the menu button (13.1, the media query of Shell.module.css). */
const DRAWER_QUERY = '(max-width: 781px)';

/**
 * On a screen under 600 px wide the drawer (at most 18rem) leaves no room beside it for a bubble (also 18rem), so
 * the bubble opens below the entry, over the entries that follow. There only keyboard focus shows it, and the
 * pointer passes through it: a pointer on its way down the menu never lands on a bubble.
 */
const NO_SIDE_ROOM_QUERY = '(max-width: 599px)';

/** True while the media query matches; false where matchMedia is missing (jsdom). */
function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (onChange: () => void) => {
      if (typeof window.matchMedia !== 'function') return () => {};
      const list = window.matchMedia(query);
      list.addEventListener('change', onChange);
      return () => list.removeEventListener('change', onChange);
    },
    [query],
  );
  return useSyncExternalStore(
    subscribe,
    () => typeof window.matchMedia === 'function' && window.matchMedia(query).matches,
    () => false,
  );
}

/**
 * Where an entry's help bubble opens: beside the menu, on the side away from the page edge it is docked to (right
 * in left-to-right languages, left in right-to-left ones), so it never covers the entry under the pointer. On a
 * narrow screen there is no room beside the drawer, so there the bubble opens below the entry (and shows on
 * keyboard focus only). flip and shift in Tooltip keep it inside the viewport.
 */
export function menuHelpPlacement(dir: 'ltr' | 'rtl', sideRoom: boolean): Placement {
  if (!sideRoom) return 'bottom-start';
  return dir === 'rtl' ? 'left' : 'right';
}

interface MenuHelpProps {
  text: string | undefined;
  placement: Placement;
  /** False on a narrow screen, where the bubble lies over the entries below: keyboard focus only. */
  showOnHover: boolean;
  children: ReactElement;
}

/**
 * Wraps a menu link in its help bubble when the entry has a description. Shell.module.css (.menu li > span)
 * stretches Tooltip's anchor span over the whole row, so the bubble lines up beside the menu.
 */
function MenuHelp({ text, placement, showOnHover, children }: MenuHelpProps) {
  if (!text) return children;
  return (
    <Tooltip content={text} placement={placement} delayMs={MENU_HELP_DELAY_MS} showOnHover={showOnHover}>
      {children}
    </Tooltip>
  );
}

/** True when `href` (an AdminMenuItem href) names the page the user is on. */
export function isCurrent(href: string, location: Pick<Location, 'pathname' | 'search'>): boolean {
  const target = new URL(routerPath(href), 'http://admin.invalid');
  if (target.pathname !== location.pathname) return false;
  const here = new URLSearchParams(location.search);
  return DISTINCT_PARAMS.every((key) => target.searchParams.get(key) === here.get(key));
}

/** True when the user is on one of the group's pages, or below one of them (/users/5 under /users). */
function isGroupCurrent(item: AdminMenuItem, location: Pick<Location, 'pathname' | 'search'>): boolean {
  const entries = item.children.length > 0 ? item.children : [item];
  return entries.some((entry) => {
    if (isCurrent(entry.href, location)) return true;
    const path = routerPath(entry.href).split('?')[0] ?? '';
    return path !== '/' && location.pathname.startsWith(`${path}/`);
  });
}

export interface SideMenuProps {
  id: string;
  items: readonly AdminMenuItem[];
  /** The drawer is open (under 782 px). */
  open: boolean;
  /** The id of the menu button, which gets focus back when Escape closes the drawer from inside it. */
  toggleId: string;
  /** Closes the drawer: Escape, or a link was followed. */
  onClose(): void;
}

/**
 * The admin menu (13.1): one entry per group; the current group shows its entries below it. An entry with a
 * description gets a help bubble (Tooltip) beside the menu.
 */
export function SideMenu({ id, items, open, toggleId, onClose }: SideMenuProps) {
  const { t, dir } = useI18n();
  const location = useLocation();
  const drawer = useMediaQuery(DRAWER_QUERY);
  const sideRoom = !useMediaQuery(NO_SIDE_ROOM_QUERY);
  const placement = menuHelpPlacement(dir, sideRoom);
  // A closed drawer is hidden, so its bubbles go too: a link followed from the drawer closes it, and its bubble
  // would otherwise stay on screen next to an entry nobody can see.
  const help = (text: string | undefined) => (!drawer || open ? text : undefined);

  // Escape closes the open drawer wherever focus is. Focus inside the drawer would be lost when it hides, so it
  // goes back to the menu button.
  const onEscape = useEffectEvent((event: globalThis.KeyboardEvent) => {
    if (event.key !== 'Escape' || event.defaultPrevented) return;
    const nav = document.getElementById(id);
    if (nav?.contains(document.activeElement)) document.getElementById(toggleId)?.focus();
    onClose();
  });
  useEffect(() => {
    if (!open) return;
    const listener = (event: globalThis.KeyboardEvent) => onEscape(event);
    document.addEventListener('keydown', listener);
    return () => document.removeEventListener('keydown', listener);
  }, [open]);

  return (
    <nav
      id={id}
      aria-label={t('shell.menu.label')}
      className={[styles.nav, open ? styles.navOpen : ''].filter(Boolean).join(' ')}
    >
      <ul className={styles.menu}>
        {items.map((item) => {
          const Icon = iconFor(item.icon);
          const groupCurrent = isGroupCurrent(item, location);
          const hasChildren = item.children.length > 0;
          const current = !hasChildren && isCurrent(item.href, location);
          return (
            <li key={item.id} className={groupCurrent ? styles.groupCurrent : undefined}>
              <MenuHelp text={help(item.description)} placement={placement} showOnHover={sideRoom}>
                <Link
                  to={routerPath(item.href)}
                  className={[styles.item, current ? styles.current : ''].filter(Boolean).join(' ')}
                  aria-current={current ? 'page' : undefined}
                  onClick={onClose}
                >
                  <span className={styles.icon}>
                    {Icon ? <Icon size={18} aria-hidden="true" focusable="false" /> : null}
                  </span>
                  <span>{item.label}</span>
                  {item.badge ? (
                    <span className={styles.badge}>
                      {item.badge}
                      <span className="fo-visually-hidden"> {t('shell.menu.badge', { count: item.badge })}</span>
                    </span>
                  ) : null}
                </Link>
              </MenuHelp>
              {hasChildren && groupCurrent ? (
                <ul className={styles.submenu}>
                  {item.children.map((child) => {
                    const childCurrent = isCurrent(child.href, location);
                    return (
                      <li key={child.id}>
                        <MenuHelp text={help(child.description)} placement={placement} showOnHover={sideRoom}>
                          <Link
                            to={routerPath(child.href)}
                            className={[styles.item, childCurrent ? styles.current : ''].filter(Boolean).join(' ')}
                            aria-current={childCurrent ? 'page' : undefined}
                            onClick={onClose}
                          >
                            {child.label}
                          </Link>
                        </MenuHelp>
                      </li>
                    );
                  })}
                </ul>
              ) : null}
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
