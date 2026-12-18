import { CircleUser, House, LogOut, Menu } from 'lucide-react';
import { Link } from 'react-router';
import { Button } from '../ui/Button';
import { IconButton } from '../ui/IconButton';
import { useT } from './i18n';
import type { Me } from './session';
import { SITE_HOME, SITE_TITLE } from './site';
import styles from './Shell.module.css';

export interface AdminBarProps {
  me: Me;
  menuId: string;
  menuToggleId: string;
  menuOpen: boolean;
  onToggleMenu(): void;
  onLogout(): void;
  loggingOut: boolean;
}

/**
 * The top bar (13.1): the menu button under 782 px, the site name linking to the site, and the user with Log out.
 * The command palette button, the "New" menu, notices and the colour scheme toggle join it in P2.
 */
export function AdminBar({ me, menuId, menuToggleId, menuOpen, onToggleMenu, onLogout, loggingOut }: AdminBarProps) {
  const t = useT();

  return (
    <header className={styles.bar}>
      <IconButton
        id={menuToggleId}
        className={styles.menuToggle}
        icon={Menu}
        label={t('shell.bar.menu')}
        aria-expanded={menuOpen}
        aria-controls={menuId}
        onClick={onToggleMenu}
      />
      <a className={styles.site} href={SITE_HOME}>
        <House size={18} aria-hidden="true" focusable="false" />
        <span>{SITE_TITLE}</span>
        <span className="fo-visually-hidden"> {t('shell.bar.view_site')}</span>
      </a>
      <div className={styles.user}>
        <Link to="/profile">
          <CircleUser size={18} aria-hidden="true" focusable="false" />
          <span>{me.displayName || me.login}</span>
        </Link>
        <Button variant="tertiary" size="small" busy={loggingOut} onClick={onLogout}>
          <LogOut size={16} aria-hidden="true" focusable="false" />
          {t('shell.bar.logout')}
        </Button>
      </div>
    </header>
  );
}
