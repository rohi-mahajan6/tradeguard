import { expect, test } from '../fixtures/ui';
import { users } from '../test-data/users';

test.describe('portfolio page', { tag: ['@ui', '@portfolio'] }, () => {
  test.use({ user: users.holder1.username });

  test.beforeEach(async ({ hooks }) => {
    await hooks.pauseFeed();
  });

  test(
    'shows seeded positions and P&L in rupees',
    { tag: ['@smoke', '@critical'] },
    async ({ portfolioPage }) => {
      await portfolioPage.goto();

      await expect(portfolioPage.cell('NOVX', 'qty')).toHaveText('10');
      await expect(portfolioPage.cell('NOVX', 'avg')).toHaveText('1200.00');
      await expect(portfolioPage.cell('NOVX', 'ltp')).toHaveText('1250.00');
      await expect(portfolioPage.cell('NOVX', 'unrealized')).toHaveText('500.00');
      await expect(portfolioPage.cell('ZENT', 'unrealized')).toHaveText('1525.00');
      await expect(portfolioPage.totalUnrealized).toHaveText('2025.00');
      await expect(portfolioPage.totalRealized).toHaveText('0.00');
    },
  );

  test('P&L updates on its own when the price moves, including a loss', async ({
    hooks,
    portfolioPage,
  }) => {
    await portfolioPage.goto();
    await expect(portfolioPage.cell('NOVX', 'unrealized')).toHaveText('500.00');

    await hooks.setPrice('NOVX', 115000);

    await expect(portfolioPage.cell('NOVX', 'ltp')).toHaveText('1150.00');
    await expect(portfolioPage.cell('NOVX', 'unrealized')).toHaveText('-500.00');
    await expect(portfolioPage.cell('NOVX', 'unrealized')).toHaveClass(/\bdown\b/);
  });
});

test.describe('portfolio page for a new user', { tag: ['@ui', '@portfolio'] }, () => {
  test('shows an empty state', async ({ portfolioPage }) => {
    await portfolioPage.goto();
    await expect(portfolioPage.empty).toBeVisible();
    await expect(portfolioPage.totalUnrealized).toHaveText('0.00');
  });
});
