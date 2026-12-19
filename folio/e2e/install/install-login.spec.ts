// Phase 0 acceptance in the browser (PLAN 18.3, 13.2, 13.1): a fresh server, the wizard with the setup code, the
// empty dashboard, log out, log in again, a wrong password refused, and the login screen checked with axe.
import { expect, test } from '@playwright/test';
import { expectNoAxeViolations } from '../helpers/a11y.js';
import { login, logout, submitLogin } from '../helpers/auth.js';
import { en } from '../helpers/i18n.js';
import { installSite, type AdminAccount } from '../helpers/install.js';
import { startServer, type FolioServer } from '../helpers/server.js';

test.describe.configure({ mode: 'serial' });

let server: FolioServer;
let admin: AdminAccount;

test.beforeAll(async () => {
  server = await startServer({ demo: false });
});

test.afterAll(async () => {
  await server?.stop();
});

test('a fresh server sends every page to the wizard', async ({ page }) => {
  expect(server.installed).toBe(false);
  await page.goto(`${server.url}/`);
  await expect(page).toHaveURL(`${server.url}/install`);
  await page.goto(`${server.url}/admin/`);
  await expect(page).toHaveURL(`${server.url}/install`);
  await expect(page.getByRole('heading', { level: 1, name: en('install.code.heading') })).toBeVisible();
});

test('a wrong setup code is refused', async ({ page }) => {
  await page.goto(`${server.url}/install`);
  await page.getByLabel(en('install.field.setup_code'), { exact: true }).fill('AAAA-AAAA-AA');
  await page.getByRole('button', { name: en('install.action.continue') }).click();
  await expect(page.getByText(en('install.error.code_wrong'))).toBeVisible();
  await expect(page).toHaveURL(`${server.url}/install`);
});

test('install with the setup code, then log out and in again', async ({ page }) => {
  await test.step('the wizard installs the site and signs the administrator in', async () => {
    admin = await installSite(page, server);
  });

  await test.step('the dashboard opens, and the top bar names the administrator and offers Log out', async () => {
    await expect(page.getByRole('main')).toBeVisible();
    await expect(page.getByRole('link', { name: admin.displayName })).toBeVisible();
    await expect(page.getByRole('button', { name: en('shell.bar.logout'), exact: true })).toBeVisible();
  });

  await test.step('after install the wizard is gone', async () => {
    const res = await page.request.get(`${server.url}/install`);
    expect(res.status()).toBe(404);
  });

  await test.step('log out', async () => {
    await logout(page);
    await page.goto(`${server.url}/admin/`);
    await expect(page).toHaveURL(/\/admin\/login/);
  });

  await test.step('log in with the login name', async () => {
    await login(page, server.url, { login: admin.login, password: admin.password });
    await logout(page);
  });

  await test.step('log in with the email address', async () => {
    await login(page, server.url, { login: admin.email, password: admin.password });
    await logout(page);
  });
});

test('a wrong password is refused', async ({ page }) => {
  await submitLogin(page, server.url, { login: admin.login, password: 'not-the-password-2026' });
  // The notice in the form; the live region announces the same text to screen readers.
  await expect(page.locator('form').getByText(en('server.errors.login_failed'))).toBeVisible();
  await expect(page).toHaveURL(`${server.url}/admin/login`);
  await expect(page.getByLabel(en('shell.login.password_label'))).toHaveValue('');
  await expect(page.getByRole('heading', { level: 1, name: en('shell.screen.dashboard') })).toHaveCount(0);
});

test('the login screen has no serious or critical axe violations', async ({ page }) => {
  await page.goto(`${server.url}/admin/login`);
  await expect(page.getByRole('heading', { level: 1, name: en('shell.login.title') })).toBeVisible();
  await expectNoAxeViolations(page, { name: 'login' });
});
