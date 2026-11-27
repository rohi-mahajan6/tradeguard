import { test as base } from './index';
import { ApiClient } from '../helpers/apiClient';
import { TestHooks } from '../helpers/testHooks';
import { LoginPage } from '../pages/LoginPage';
import { MarketPage } from '../pages/MarketPage';
import { OrdersPage } from '../pages/OrdersPage';
import { PortfolioPage } from '../pages/PortfolioPage';

type UiFixtures = {
  user: string;
  loginPage: LoginPage;
  marketPage: MarketPage;
  ordersPage: OrdersPage;
  portfolioPage: PortfolioPage;
};

export const test = base.extend<UiFixtures>({
  // Which seeded user the page is logged in as. Override per file with test.use({ user: ... }).
  user: ['trader1', { option: true }],

  // Logs in through the API and puts the token where the UI keeps it, so UI tests skip the login
  // form. Playwright's own `request` fixture depends on storageState, so this one must not use it
  // (or anything built on it); it opens its own short-lived context instead. It resets first so a
  // user locked by an earlier test can log in.
  storageState: async ({ playwright, user, baseURL }, use) => {
    const context = await playwright.request.newContext({ baseURL });
    await new TestHooks(context).reset();
    const token = await new ApiClient(context).tokenFor(user);
    await context.dispose();
    await use({
      cookies: [],
      origins: [{ origin: baseURL!, localStorage: [{ name: 'token', value: token }] }],
    });
  },

  loginPage: async ({ page }, use) => {
    await use(new LoginPage(page));
  },
  marketPage: async ({ page }, use) => {
    await use(new MarketPage(page));
  },
  ordersPage: async ({ page }, use) => {
    await use(new OrdersPage(page));
  },
  portfolioPage: async ({ page }, use) => {
    await use(new PortfolioPage(page));
  },
});

export { expect } from '@playwright/test';
