import { expect, test } from '../fixtures/ui';
import { users } from '../test-data/users';

// Drives the real UI, then checks the API and the database agree with what the screen shows.
test.describe('UI to API to DB', { tag: ['@integration', '@orders', '@funds'] }, () => {
  test.beforeEach(async ({ hooks }) => {
    await hooks.pauseFeed();
  });

  test(
    'a limit order placed and cancelled in the UI is stored and released in the DB',
    {
      tag: '@critical',
    },
    async ({ marketPage, ordersPage, loginAs, db }) => {
      const { username } = users.trader1;

      await marketPage.goto();
      await marketPage.orderForm.place({
        symbol: 'NOVX',
        side: 'BUY',
        type: 'LIMIT',
        qty: '10',
        price: '1230.00',
      });
      await expect(marketPage.orderForm.message).toHaveText(/^Order \d+ OPEN$/);
      const orderId = await marketPage.orderForm.placedOrderId();

      const trader = await loginAs(username);
      expect(await trader.order(orderId), `API view of order ${orderId}`).toMatchObject({
        symbol: 'NOVX',
        side: 'BUY',
        type: 'LIMIT',
        qty: 10,
        price: 123000,
        status: 'OPEN',
        blocked: 1_230_000,
      });
      expect(await db.orderStatus(orderId)).toEqual({ status: 'OPEN', blocked: 1_230_000 });
      expect(await db.funds(username), 'db funds after placing').toEqual({
        available: 8_770_000,
        blocked: 1_230_000,
      });

      await marketPage.header.goTo('orders');
      await ordersPage.cancel(orderId);
      await expect(ordersPage.status(orderId)).toHaveText('CANCELLED');

      expect(await db.orderStatus(orderId)).toEqual({ status: 'CANCELLED', blocked: 0 });
      expect(await db.funds(username), 'db funds after cancel').toEqual({
        available: users.trader1.availablePaise,
        blocked: 0,
      });
      expect(await db.orderEvents(orderId)).toEqual(['-> OPEN', 'OPEN -> CANCELLED']);
    },
  );

  test('a market buy in the UI creates the holding shown on the portfolio page', async ({
    marketPage,
    portfolioPage,
    db,
  }) => {
    await marketPage.goto();
    await marketPage.orderForm.place({ symbol: 'ZENT', side: 'BUY', type: 'MARKET', qty: '4' });
    await expect(marketPage.orderForm.message).toHaveText(/EXECUTED at 480\.50$/);

    expect(await db.holding(users.trader1.username, 'ZENT')).toEqual({
      qty: 4,
      avgPrice: 48050,
      realizedPnl: 0,
    });

    await marketPage.header.goTo('portfolio');
    await expect(portfolioPage.cell('ZENT', 'qty')).toHaveText('4');
    await expect(portfolioPage.cell('ZENT', 'avg')).toHaveText('480.50');
    await expect(portfolioPage.header.fundsAvailable).toHaveText('98078.00');
  });
});
