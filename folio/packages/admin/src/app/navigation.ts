import { ADMIN_BASENAME } from './routes';

/** The query key the login screen reads the page to return to from. */
export const NEXT_PARAM = 'next';

/**
 * The admin path to go to after a login, from `?next=`: a path inside the admin only (with or without /admin in
 * front), never another site and never the login screen itself. Anything else gives the dashboard.
 */
export function safeNextPath(raw: string | null | undefined): string {
  if (!raw) return '/';
  let path = raw.trim();
  if (path === ADMIN_BASENAME || path.startsWith(`${ADMIN_BASENAME}/`) || path.startsWith(`${ADMIN_BASENAME}?`)) {
    path = path.slice(ADMIN_BASENAME.length) || '/';
    if (path.startsWith('?')) path = `/${path}`;
  }
  if (!path.startsWith('/') || path.startsWith('//') || path.includes('\\')) return '/';
  if ([...path].some((c) => c.charCodeAt(0) < 0x20)) return '/';
  if (path === '/login' || path.startsWith('/login/') || path.startsWith('/login?')) return '/';
  return path;
}

/** The login path that comes back to `path` afterwards; the dashboard needs no `next`. */
export function loginPathFor(path: string): string {
  return path === '/' ? '/login' : `/login?${NEXT_PARAM}=${encodeURIComponent(path)}`;
}
