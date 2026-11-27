import { expect, test } from '../fixtures/ui';

const sections = [
  { name: 'orders', url: /\/orders\.html$/ },
  { name: 'portfolio', url: /\/portfolio\.html$/ },
  { name: 'market', url: /\/market\.html$/ },
] as const;

test.describe('header navigation', { tag: '@ui' }, () => {
  test('the root URL opens the market page', async ({ page }) => {
    await page.goto('/');
    await expect(page).toHaveURL(/\/market\.html$/);
  });

  test('each nav link opens its page and is marked active', async ({ page, marketPage }) => {
    await marketPage.goto();
    for (const { name, url } of sections) {
      await marketPage.header.goTo(name);
      await expect(page).toHaveURL(url);
      await expect(page.getByTestId(`nav-${name}`)).toHaveClass(/\bactive\b/);
      await expect(marketPage.header.username, `header on ${name}`).toHaveText('trader1');
    }
  });
});
