import { expect, test } from '../../fixtures';
import { holder1Holdings, orders } from '../../test-data/orders';
import { users } from '../../test-data/users';

test.describe('market orders', { tag: ['@orders', '@funds'] }, () => {
  test.beforeEach(async ({ hooks }) => {
    await hooks.pauseFeed();
  });

  test(
    'MARKET BUY fills at the current price and debits qty x price',
    {
      tag: ['@bug-double-debit', '@smoke', '@critical'],
    },
    async ({ loginAs, hooks, db }) => {
      await hooks.setPrice('NOVX', 124000);
      const trader = await loginAs(users.trader1.username);

      const order = await trader.place(orders.marketBuy('NOVX', 10));

      expect(order).toMatchObject({ status: 'EXECUTED', fillPrice: 124000, blocked: 0 });
      expect(await trader.funds(), 'available = 100000.00 - 10 x 1240.00').toEqual({
        availablePaise: 8_760_000,
        blockedPaise: 0,
      });
      expect(await db.holding(users.trader1.username, 'NOVX')).toEqual({
        qty: 10,
        avgPrice: 124000,
        realizedPnl: 0,
      });
      expect(await db.trades(order.id)).toEqual([{ qty: 10, price: 124000 }]);
      expect(await db.orderEvents(order.id)).toEqual(['-> OPEN', 'OPEN -> EXECUTED']);
    },
  );

  test('MARKET BUY uses the latest price, not an older one', async ({ loginAs, hooks }) => {
    await hooks.setPrice('NOVX', 124000);
    await hooks.setPrice('NOVX', 126000);
    const trader = await loginAs(users.trader1.username);
    const order = await trader.place(orders.marketBuy('NOVX', 1));
    expect(order.fillPrice).toBe(126000);
  });

  test(
    'MARKET SELL credits proceeds and realizes P&L against the average price',
    {
      tag: '@critical',
    },
    async ({ loginAs, hooks, db }) => {
      await hooks.setPrice('NOVX', 130000);
      const holder = await loginAs(users.holder1.username);

      const order = await holder.place(orders.marketSell('NOVX', 4));

      expect(order).toMatchObject({ status: 'EXECUTED', fillPrice: 130000 });
      expect(await holder.funds(), 'available = 50000.00 + 4 x 1300.00').toEqual({
        availablePaise: 5_520_000,
        blockedPaise: 0,
      });
      expect(
        await db.holding(users.holder1.username, 'NOVX'),
        'realized = 4 x (1300 - 1200)',
      ).toEqual({ qty: 6, avgPrice: holder1Holdings.NOVX.avgPrice, realizedPnl: 40_000 });
    },
  );

  test('selling the whole holding keeps the row at qty 0 with its realized P&L', async ({
    loginAs,
    db,
  }) => {
    const holder = await loginAs(users.holder1.username);
    // ZENT is at its previous close, 480.50.
    await holder.place(orders.marketSell('ZENT', holder1Holdings.ZENT.qty));

    expect(
      await db.holding(users.holder1.username, 'ZENT'),
      'realized = 50 x (480.50 - 450.00)',
    ).toEqual({ qty: 0, avgPrice: holder1Holdings.ZENT.avgPrice, realizedPnl: 152_500 });
  });

  test(
    'funds always match the trade history',
    { tag: '@funds' },
    async ({ loginAs, hooks, db }) => {
      const trader = await loginAs(users.trader1.username);
      await trader.place(orders.marketBuy('NOVX', 3));
      await hooks.setPrice('NOVX', 127000);
      await trader.place(orders.marketBuy('NOVX', 2));
      await trader.place(orders.marketSell('NOVX', 4));

      const ledger = await db.fundsLedger(users.trader1.username, users.trader1.availablePaise);
      expect(ledger.actual, 'available + blocked vs start - buys + sells').toBe(ledger.expected);
    },
  );
});
