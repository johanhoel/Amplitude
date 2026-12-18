import { isRouteErrorResponse, Link, useRouteError } from 'react-router';
import { Button } from '../ui/Button';
import { Notice } from '../ui/Notice';
import { isApiError } from './api';
import { errorText } from './errors';
import { useT } from './i18n';

/** An admin path that matches no screen. */
export function NotFoundScreen() {
  const t = useT();
  return (
    <>
      <h1>{t('shell.screen.not_found')}</h1>
      <p>{t('shell.not_found.text')}</p>
      <p>
        <Link to="/">{t('shell.not_found.back')}</Link>
      </p>
    </>
  );
}

/** Shown in place of a screen the user's role may not open (6). The server refuses the data in any case. */
export function ForbiddenScreen() {
  const t = useT();
  return (
    <>
      <h1>{t('shell.forbidden.title')}</h1>
      <Notice level="warning">{t('shell.forbidden.text')}</Notice>
      <p>
        <Link to="/">{t('shell.not_found.back')}</Link>
      </p>
    </>
  );
}

/**
 * The error boundary of each screen route: the shell stays, the screen shows what went wrong and a way to load
 * it again (a screen's code can fail to load after an update).
 */
export function ScreenError() {
  const t = useT();
  const error = useRouteError();
  let detail: string | null = null;
  if (isApiError(error)) detail = errorText(error, t);
  else if (isRouteErrorResponse(error)) detail = `${error.status} ${error.statusText}`;
  return (
    <>
      <h1>{t('shell.error.title')}</h1>
      <Notice level="error">
        <p>{t('shell.error.text')}</p>
        {detail ? <p>{detail}</p> : null}
      </Notice>
      <Button onClick={() => window.location.reload()}>{t('shell.error.reload')}</Button>
    </>
  );
}
