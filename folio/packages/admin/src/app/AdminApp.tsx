import { keepPreviousData, QueryClientProvider, useQuery, type QueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
// RouterProvider from 'react-router' itself: under vitest 'react-router/dom' loads a second copy of the router.
import { RouterProvider, type DataRouter } from 'react-router';
import { Button } from '../ui/Button';
import { AnnouncerProvider } from '../ui/LiveRegion';
import { Notice } from '../ui/Notice';
import { ToastProvider } from '../ui/Toast';
import { isApiError } from './api';
import { englishI18n, I18nProvider, loadAdminI18n, type AdminI18n } from './i18n';
import { sessionQuery, type ColorScheme } from './session';
import styles from './Shell.module.css';

/** Where the server sends a fresh install (13.2). */
export const INSTALL_PATH = '/install';

/** Sets lang, dir and data-scheme on <html>: screen readers, Intl and the token set (13.17) follow them. */
function useDocumentAttributes(i18n: AdminI18n | undefined, scheme: ColorScheme) {
  useEffect(() => {
    const root = document.documentElement;
    root.dataset['scheme'] = scheme;
    if (i18n) {
      root.lang = i18n.lang;
      root.dir = i18n.dir;
    }
  }, [i18n, scheme]);
}

/** The page shown when the session cannot be read at all: the server is down, or answered nonsense. */
function BootError({ onRetry }: { onRetry(): void }) {
  const { t } = englishI18n();
  return (
    <div className={styles.public}>
      <main>
        <h1>{t('shell.boot.title')}</h1>
        <Notice level="error">{t('shell.boot.text')}</Notice>
        <Button variant="primary" onClick={onRetry}>
          {t('shell.boot.retry')}
        </Button>
      </main>
    </div>
  );
}

/**
 * Loads the session, then the translation bundle for its admin language, and only then renders the router, so
 * the first screen already shows the user's language (11.1). A fresh install goes to /install.
 */
function Boot({ router }: { router: DataRouter }) {
  const session = useQuery(sessionQuery);
  const lang = session.data?.adminLanguage;
  const i18n = useQuery({
    queryKey: ['i18n', 'admin', lang],
    queryFn: ({ signal }) => loadAdminI18n(lang ?? 'en', signal),
    enabled: lang !== undefined,
    staleTime: Infinity,
    gcTime: Infinity,
    retry: false,
    placeholderData: keepPreviousData,
  });
  const notInstalled = isApiError(session.error) && session.error.code === 'not_installed';

  useDocumentAttributes(i18n.data, session.data?.user?.colorScheme ?? 'system');
  useEffect(() => {
    if (notInstalled) window.location.replace(INSTALL_PATH);
  }, [notInstalled]);

  if (session.data === undefined) {
    if (session.isError && !notInstalled) return <BootError onRetry={() => void session.refetch()} />;
    return null;
  }
  if (i18n.data === undefined) return null;
  return (
    <I18nProvider value={i18n.data}>
      <AnnouncerProvider>
        <ToastProvider>
          <RouterProvider router={router} />
        </ToastProvider>
      </AnnouncerProvider>
    </I18nProvider>
  );
}

/** The admin app: the query client, the boot gate and the router. */
export function AdminApp({ queryClient, router }: { queryClient: QueryClient; router: DataRouter }) {
  return (
    <QueryClientProvider client={queryClient}>
      <Boot router={router} />
    </QueryClientProvider>
  );
}
