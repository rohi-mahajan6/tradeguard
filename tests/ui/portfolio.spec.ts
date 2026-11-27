import { expect, test } from '../fixtures/ui';
import { users } from '../test-data/users';

test.describe('portfolio page', { tag: ['@ui', '@portfolio'] }, () => {
  test.use({ user: users.holder1.username });

  test.beforeEach(async ({ hooks }) => {
    await hooks.pauseFeed();
  });

  test(
    'shows seeded positions and P&L in rupees',
    { tag: ['@bug-pnl-rounding', '@smoke', '@critical'] },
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

test.describe('selling from the order form', { tag: ['@ui', '@portfolio', '@orders'] }, () => {
  test.use({ user: users.holder1.username });

  test(
    'a MARKET SELL credits funds and shows realized P&L on the portfolio page',
    {
      tag: '@critical',
    },
    async ({ hooks, marketPage, portfolioPage }) => {
      await hooks.pauseFeed();
      await hooks.setPrice('NOVX', 130000);
      await marketPage.goto();

      await marketPage.orderForm.place({ symbol: 'NOVX', side: 'SELL', type: 'MARKET', qty: '4' });

      await expect(marketPage.orderForm.message).toHaveText(/^Order \d+ EXECUTED at 1300\.00$/);
      await expect(marketPage.header.fundsAvailable).toHaveText('55200.00');

      await marketPage.header.goTo('portfolio');
      await expect(portfolioPage.cell('NOVX', 'qty')).toHaveText('6');
      await expect(portfolioPage.cell('NOVX', 'avg')).toHaveText('1200.00');
      await expect(portfolioPage.cell('NOVX', 'realized'), '4 x (1300 - 1200)').toHaveText(
        '400.00',
      );
      await expect(portfolioPage.cell('NOVX', 'unrealized'), '6 x (1300 - 1200)').toHaveText(
        '600.00',
      );
    },
  );
});

test.describe('portfolio page for a new user', { tag: ['@ui', '@portfolio'] }, () => {
  test('shows an empty state', async ({ portfolioPage }) => {
    await portfolioPage.goto();
    await expect(portfolioPage.empty).toBeVisible();
    await expect(portfolioPage.totalUnrealized).toHaveText('0.00');
  });
});
