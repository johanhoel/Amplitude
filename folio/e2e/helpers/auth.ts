// Login and logout through the admin screens (PLAN 13.1): /admin/login and the Log out button in the top bar.
import { expect, type Page } from '@playwright/test';
import { en } from './i18n.js';

export interface Credentials {
  /** A login or an email address. */
  login: string;
  password: string;
}

/** Opens /admin/login, fills the form and submits it, without waiting for the outcome. */
export async function submitLogin(page: Page, baseURL: string, account: Credentials): Promise<void> {
  await page.goto(`${baseURL}/admin/login`);
  await expect(page.getByRole('heading', { level: 1, name: en('shell.login.title') })).toBeVisible();
  await page.getByLabel(en('shell.login.login_label')).fill(account.login);
  await page.getByLabel(en('shell.login.password_label')).fill(account.password);
  await page.getByRole('button', { name: en('shell.login.submit'), exact: true }).click();
}

/** True on the dashboard: the wizard lands on /admin/, a login on /admin. */
export function isDashboardUrl(url: URL): boolean {
  return url.pathname === '/admin' || url.pathname === '/admin/';
}

/** Logs in and waits for the dashboard. */
export async function login(page: Page, baseURL: string, account: Credentials): Promise<void> {
  await submitLogin(page, baseURL, account);
  await page.waitForURL(isDashboardUrl);
  await expect(page.getByRole('heading', { level: 1, name: en('shell.screen.dashboard') })).toBeVisible();
}

/** Logs out with the top bar button and waits for the login screen with its "logged out" notice. */
export async function logout(page: Page): Promise<void> {
  await page.getByRole('button', { name: en('shell.bar.logout'), exact: true }).click();
  await page.waitForURL(/\/admin\/login$/);
  await expect(page.getByText(en('shell.login.logged_out'))).toBeVisible();
}
