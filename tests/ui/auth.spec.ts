import jwt from 'jsonwebtoken';
import { expect, test } from '../fixtures/ui';
import { env } from '../helpers/env';
import {
  INVALID_LOGIN_MESSAGE,
  LOCKED_MESSAGE,
  MAX_FAILED_LOGINS,
  users,
} from '../test-data/users';

// The only UI tests that use the login form. Everything else logs in through the API.
test.use({ storageState: { cookies: [], origins: [] } });

test.describe('login page', { tag: ['@ui', '@auth'] }, () => {
  test(
    'valid login opens the market page with my name and funds',
    {
      tag: ['@smoke', '@critical'],
    },
    async ({ page, loginPage, marketPage }) => {
      await loginPage.goto();
      await loginPage.login(users.trader1.username, env.seedPassword);

      await expect(page).toHaveURL(/\/market\.html$/);
      await expect(marketPage.header.username).toHaveText(users.trader1.username);
      await expect(marketPage.header.fundsAvailable).toHaveText('100000.00');
      await expect(marketPage.header.fundsBlocked).toHaveText('0.00');
    },
  );

  test('wrong password shows an error and stays on the login page', async ({ page, loginPage }) => {
    await loginPage.goto();
    await loginPage.login(users.trader1.username, 'wrong-password');

    await expect(loginPage.error).toHaveText(INVALID_LOGIN_MESSAGE);
    await expect(page).toHaveURL(/\/login\.html$/);
  });

  test('a locked account shows the lockout message', async ({ api, loginPage }) => {
    for (let i = 0; i < MAX_FAILED_LOGINS; i++) {
      await api.login(users.trader2.username, 'wrong-password');
    }
    await loginPage.goto();
    await loginPage.login(users.trader2.username, env.seedPassword);

    await expect(loginPage.error).toHaveText(LOCKED_MESSAGE);
  });

  test('opening a page without a token redirects to login', async ({ page }) => {
    await page.goto('/orders.html');
    await expect(page).toHaveURL(/\/login\.html$/);
  });

  test(
    'an expired token sends the user back to login with a message',
    {
      tag: ['@critical', '@bug-token-no-expiry'],
    },
    async ({ page, loginPage }) => {
      const now = Math.floor(Date.now() / 1000);
      const expired = jwt.sign({ sub: '1', iat: now - 120, exp: now - 60 }, env.jwtSecret);
      await page.addInitScript((token) => localStorage.setItem('token', token), expired);

      await page.goto('/market.html');

      await expect(page).toHaveURL(/\/login\.html\?reason=expired$/);
      await expect(loginPage.info).toHaveText('Your session has expired. Please log in again.');
    },
  );

  test('log out clears the session', async ({ page, loginPage, marketPage }) => {
    await loginPage.goto();
    await loginPage.login(users.trader1.username, env.seedPassword);
    await expect(marketPage.header.username).toHaveText(users.trader1.username);

    await marketPage.header.logoutButton.click();
    await expect(page).toHaveURL(/\/login\.html$/);

    await page.goto('/market.html');
    await expect(page, 'no token left, so the guard redirects').toHaveURL(/\/login\.html$/);
  });
});
