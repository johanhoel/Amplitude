/**
 * The site title as the admin HTML's <title> gives it when the page loads, read once before the shell starts
 * changing document.title. The built index.html says "Folio"; the server writes the site title there when it
 * serves /admin (server/src/app.ts), next to data-scheme (13.17).
 */
export const SITE_TITLE: string = (typeof document !== 'undefined' && document.title.trim()) || 'Folio';

/** The public site's home, outside the admin. */
export const SITE_HOME = '/';
