import { createBrowserRouter, Outlet, type RouteObject } from 'react-router';
import { LiveRegion } from '../ui/LiveRegion';
import { DocumentTitleProvider } from './documentTitle';
import { ADMIN_BASENAME, routes, type ScreenHandle } from './routes';
import { Shell, useRouteDocumentTitle, useScreenHandle } from './Shell';
import { NotFoundScreen, ScreenError } from './StatusScreens';
import styles from './Shell.module.css';

/**
 * Login, reset and invite: no shell around them, the live regions still there for their errors. The page is the
 * main landmark, so the screen's heading and fields sit in one (axe landmark-one-main and region).
 */
function PublicLayout() {
  const setTitle = useRouteDocumentTitle(useScreenHandle());
  return (
    <main className={styles.public}>
      <DocumentTitleProvider setTitle={setTitle}>
        <Outlet />
      </DocumentTitleProvider>
      <LiveRegion />
    </main>
  );
}

function isPublic(route: RouteObject): boolean {
  return (route.handle as ScreenHandle | undefined)?.capability === null;
}

const notFound: RouteObject = {
  path: '*',
  handle: { capability: 'read', title: 'shell.screen.not_found' } satisfies ScreenHandle,
  Component: NotFoundScreen,
};

/**
 * The route tree of the admin: the public screens of routes.tsx in PublicLayout, every other screen inside the
 * Shell with its own error boundary (so a failing screen keeps the menu), and a not-found screen.
 */
export function adminRoutes(list: RouteObject[] = routes): RouteObject[] {
  return [
    {
      Component: PublicLayout,
      children: list.filter(isPublic).map((route) => ({ ...route, ErrorBoundary: ScreenError })),
    },
    {
      Component: Shell,
      children: [...list.filter((route) => !isPublic(route)), notFound].map((route) => ({
        ...route,
        ErrorBoundary: ScreenError,
      })),
    },
  ];
}

/** The router of the admin SPA at /admin (13.1). */
export function createAdminRouter() {
  return createBrowserRouter(adminRoutes(), { basename: ADMIN_BASENAME });
}
