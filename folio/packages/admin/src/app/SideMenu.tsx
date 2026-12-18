import type { AdminMenuItem } from '@folio/shared/hooks';
import type { IconKey } from '@folio/shared/icons';
import {
  FileText,
  Image,
  Languages,
  LayoutDashboard,
  MessageSquare,
  Palette,
  Pin,
  Plug,
  Settings,
  Users,
  Wrench,
  type LucideIcon,
} from 'lucide-react';
import { useEffect, useEffectEvent } from 'react';
import { Link, useLocation, type Location } from 'react-router';
import { useT } from './i18n';
import { routerPath } from './menu';
import styles from './Shell.module.css';

/** The icons of the core menu groups by IconKey. The other keys plugin pages may name (9.8) are mapped in P3. */
const MENU_ICONS: Readonly<Partial<Record<IconKey, LucideIcon>>> = {
  'layout-dashboard': LayoutDashboard,
  pin: Pin,
  image: Image,
  'file-text': FileText,
  'message-square': MessageSquare,
  palette: Palette,
  plug: Plug,
  users: Users,
  wrench: Wrench,
  settings: Settings,
  languages: Languages,
};

/** Query keys that tell two menu entries with the same path apart (/posts/new and /posts/new?type=page). */
const DISTINCT_PARAMS = ['type'] as const;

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

/** The admin menu (13.1): one entry per group; the current group shows its entries below it. */
export function SideMenu({ id, items, open, toggleId, onClose }: SideMenuProps) {
  const t = useT();
  const location = useLocation();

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
          const Icon = item.icon ? MENU_ICONS[item.icon] : undefined;
          const groupCurrent = isGroupCurrent(item, location);
          const hasChildren = item.children.length > 0;
          const current = !hasChildren && isCurrent(item.href, location);
          return (
            <li key={item.id} className={groupCurrent ? styles.groupCurrent : undefined}>
              <Link
                to={routerPath(item.href)}
                className={[styles.item, current ? styles.current : ''].filter(Boolean).join(' ')}
                aria-current={current ? 'page' : undefined}
                onClick={onClose}
              >
                <span className={styles.icon}>{Icon ? <Icon size={18} aria-hidden="true" focusable="false" /> : null}</span>
                <span>{item.label}</span>
                {item.badge ? (
                  <span className={styles.badge}>
                    {item.badge}
                    <span className="fo-visually-hidden"> {t('shell.menu.badge', { count: item.badge })}</span>
                  </span>
                ) : null}
              </Link>
              {hasChildren && groupCurrent ? (
                <ul className={styles.submenu}>
                  {item.children.map((child) => {
                    const childCurrent = isCurrent(child.href, location);
                    return (
                      <li key={child.id}>
                        <Link
                          to={routerPath(child.href)}
                          className={[styles.item, childCurrent ? styles.current : ''].filter(Boolean).join(' ')}
                          aria-current={childCurrent ? 'page' : undefined}
                          onClick={onClose}
                        >
                          {child.label}
                        </Link>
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
