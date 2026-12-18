// Walks the install wizard (PLAN 13.2) in the browser: the setup code, then the site and the administrator account.
// The admin ends up signed in on the dashboard, as the wizard leaves them.
import { expect, type Page } from '@playwright/test';
import { isDashboardUrl } from './auth.js';
import { en } from './i18n.js';
import type { FolioServer } from './server.js';

export interface AdminAccount {
  login: string;
  email: string;
  displayName: string;
  password: string;
}

export interface SiteSetup {
  title: string;
  tagline: string;
  /** The default content language, a code from the built-in list. */
  language: string;
  timezone: string;
  admin: AdminAccount;
}

/** Demo values only (PLAN 17.1): the Birch & Brook site and a first name. */
export const DEFAULT_SITE: SiteSetup = {
  title: 'Birch & Brook',
  tagline: 'A small studio by the water',
  language: 'en',
  timezone: 'Europe/Stockholm',
  admin: {
    login: 'alex',
    email: 'alex@example.com',
    displayName: 'Alex',
    password: 'birch-brook-admin-2026',
  },
};

/** Step 1: the setup code. Leaves the browser on step 2. */
export async function enterSetupCode(page: Page, server: Pick<FolioServer, 'url' | 'setupCode'>): Promise<void> {
  await page.goto(`${server.url}/install`);
  await expect(page.getByRole('heading', { level: 1, name: en('install.code.heading') })).toBeVisible();
  await page.getByLabel(en('install.field.setup_code'), { exact: true }).fill(await server.setupCode());
  await page.getByRole('button', { name: en('install.action.continue') }).click();
  await expect(page.getByRole('heading', { level: 1, name: en('install.site.heading') })).toBeVisible();
}

/**
 * The whole wizard: setup code, site, administrator, "Blank site". Resolves on the dashboard with the new
 * administrator signed in, and returns the account.
 */
export async function installSite(
  page: Page,
  server: Pick<FolioServer, 'url' | 'setupCode'>,
  site: Partial<Omit<SiteSetup, 'admin'>> & { admin?: Partial<AdminAccount> } = {},
): Promise<AdminAccount> {
  const setup = { ...DEFAULT_SITE, ...site, admin: { ...DEFAULT_SITE.admin, ...site.admin } };
  await enterSetupCode(page, server);

  await page.getByLabel(en('install.field.site_title'), { exact: true }).fill(setup.title);
  await page.getByLabel(en('install.field.tagline'), { exact: true }).fill(setup.tagline);
  await page.getByLabel(en('install.field.content_language'), { exact: true }).selectOption(setup.language);
  await page.getByLabel(en('install.field.timezone'), { exact: true }).selectOption(setup.timezone);
  await page.getByLabel(en('install.field.login'), { exact: true }).fill(setup.admin.login);
  await page.getByLabel(en('install.field.email'), { exact: true }).fill(setup.admin.email);
  await page.getByLabel(en('install.field.display_name'), { exact: true }).fill(setup.admin.displayName);
  await page.getByLabel(en('install.field.password'), { exact: true }).fill(setup.admin.password);
  await expect(page.getByLabel(en('install.start.blank'))).toBeChecked();
  await page.getByRole('button', { name: en('install.action.install') }).click();

  await page.waitForURL(isDashboardUrl);
  await expect(page.getByRole('heading', { level: 1, name: en('shell.screen.dashboard') })).toBeVisible();
  return setup.admin;
}
