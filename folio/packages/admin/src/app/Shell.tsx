import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { Navigate, Outlet, useLocation, useMatches } from 'react-router';
import { LiveRegion, useAnnounce } from '../ui/LiveRegion';
import { ToastArea } from '../ui/Toast';
import { AdminBar } from './AdminBar';
import { DocumentTitleProvider } from './documentTitle';
import { errorText } from './errors';
import { useT, type Translate } from './i18n';
import { buildCoreMenu } from './menu';
import { loginPathFor } from './navigation';
import type { ScreenHandle } from './routes';
import { canOpen, clearSession, useLogout, useSession } from './session';
import { SideMenu } from './SideMenu';
import { SITE_TITLE } from './site';
import { SkipLink } from './SkipLink';
import { ForbiddenScreen } from './StatusScreens';
import styles from './Shell.module.css';

export const MAIN_ID = 'fo-main';
const MENU_ID = 'fo-menu';
const MENU_TOGGLE_ID = 'fo-menu-toggle';

/** The handle of the deepest matched route that has one. */
export function useScreenHandle(): ScreenHandle | undefined {
  const matches = useMatches();
  for (let i = matches.length - 1; i >= 0; i--) {
    const handle = matches[i]?.handle as ScreenHandle | undefined;
    if (handle && typeof handle.title === 'string') return handle;
  }
  return undefined;
}

/** "Pages ‹ Site title" (13.1). */
export function documentTitle(t: Translate, screen: string | null): string {
  return screen ? t('shell.document_title', { screen, site: SITE_TITLE }) : SITE_TITLE;
}

/**
 * Sets document.title from the route's handle, or from a screen's useDocumentTitle; returns the setter the
 * screens reach through DocumentTitleProvider.
 */
export function useRouteDocumentTitle(handle: ScreenHandle | undefined): (title: string | null) => void {
  const t = useT();
  const [override, setOverride] = useState<string | null>(null);
  const screen = override ?? (handle ? t(handle.title) : null);
  useEffect(() => {
    document.title = documentTitle(t, screen);
  }, [t, screen]);
  return setOverride;
}

/**
 * The admin shell (13.1, 13.11): the skip link first, the admin bar, the side menu built from routes.tsx with
 * the capability checks of 6, the main element, and the polite and assertive live regions. A visitor without a
 * session goes to the login screen and comes back afterwards.
 */
export function Shell() {
  const t = useT();
  const { user: me, adminLanguage } = useSession();
  const queryClient = useQueryClient();
  const announce = useAnnounce();
  const logout = useLogout();
  const [loggedOut, setLoggedOut] = useState(false);
  const location = useLocation();
  const handle = useScreenHandle();
  const setTitle = useRouteDocumentTitle(handle);
  // The drawer belongs to the page it was opened on, so following a link closes it.
  const [menuOpenOn, setMenuOpenOn] = useState<string | null>(null);
  const menuOpen = menuOpenOn === location.pathname;

  const menu = useMemo(() => buildCoreMenu(t, (capability) => canOpen(me, capability)), [t, me]);

  // Logging out sets loggedOut before it clears the session, so this redirect tells the login screen why.
  if (me === null) {
    if (loggedOut) return <Navigate to="/login" replace state={{ loggedOut: true }} />;
    return <Navigate to={loginPathFor(`${location.pathname}${location.search}`)} replace />;
  }

  const onLogout = async () => {
    try {
      await logout.mutateAsync();
    } catch (error) {
      announce(errorText(error, t), 'assertive');
      return;
    }
    setLoggedOut(true);
    clearSession(queryClient, adminLanguage);
  };

  const allowed = handle ? canOpen(me, handle.capability) : true;
  return (
    <div className={styles.shell}>
      <SkipLink targetId={MAIN_ID} />
      <AdminBar
        me={me}
        menuId={MENU_ID}
        menuToggleId={MENU_TOGGLE_ID}
        menuOpen={menuOpen}
        onToggleMenu={() => setMenuOpenOn(menuOpen ? null : location.pathname)}
        onLogout={() => void onLogout()}
        loggingOut={logout.isPending}
      />
      <div className={styles.layout}>
        <SideMenu
          id={MENU_ID}
          items={menu}
          open={menuOpen}
          toggleId={MENU_TOGGLE_ID}
          onClose={() => setMenuOpenOn(null)}
        />
        <main id={MAIN_ID} tabIndex={-1} className={handle?.fullBleed === true ? `${styles.main} ${styles.fullBleed}` : styles.main}>
          <DocumentTitleProvider setTitle={setTitle}>{allowed ? <Outlet /> : <ForbiddenScreen />}</DocumentTitleProvider>
        </main>
      </div>
      <ToastArea />
      <LiveRegion />
    </div>
  );
}
