import { expect, test } from '../../fixtures';
import { orders } from '../../test-data/orders';
import { users } from '../../test-data/users';

// NOVX starts at 125000 (1250.00) after reset, and the feed is paused in every test.
test.describe('limit orders', { tag: ['@orders', '@funds'] }, () => {
  test.beforeEach(async ({ hooks }) => {
    await hooks.pauseFeed();
  });

  test(
    'BUY LIMIT below the market rests as OPEN and blocks qty x price',
    {
      tag: '@critical',
    },
    async ({ loginAs, db }) => {
      const trader = await loginAs(users.trader1.username);

      const order = await trader.place(orders.limitBuy('NOVX', 10, 123000));

      expect(order).toMatchObject({ status: 'OPEN', blocked: 1_230_000, fillPrice: null });
      expect(await trader.funds()).toEqual({ availablePaise: 8_770_000, blockedPaise: 1_230_000 });
      expect(await db.orderEvents(order.id)).toEqual(['-> OPEN']);
      expect(await db.trades(order.id)).toEqual([]);
    },
  );

  test('BUY LIMIT stays OPEN while the price is above the limit', async ({ loginAs, hooks }) => {
    const trader = await loginAs(users.trader1.username);
    const order = await trader.place(orders.limitBuy('NOVX', 10, 123000));

    await hooks.setPrice('NOVX', 123005);

    expect((await trader.order(order.id)).status).toBe('OPEN');
    expect(await trader.funds()).toEqual({ availablePaise: 8_770_000, blockedPaise: 1_230_000 });
  });

  test(
    'BUY LIMIT executes when the price reaches the limit and the block becomes the debit',
    {
      tag: ['@bug-double-debit', '@smoke', '@critical'],
    },
    async ({ loginAs, hooks, db }) => {
      const trader = await loginAs(users.trader1.username);
      const order = await trader.place(orders.limitBuy('NOVX', 10, 123000));

      await hooks.setPrice('NOVX', 123000);

      expect(await trader.order(order.id)).toMatchObject({
        status: 'EXECUTED',
        fillPrice: 123000,
        blocked: 0,
      });
      expect(
        await trader.funds(),
        'nothing blocked, available already reduced at placement',
      ).toEqual({ availablePaise: 8_770_000, blockedPaise: 0 });
      expect(await db.holding(users.trader1.username, 'NOVX')).toEqual({
        qty: 10,
        avgPrice: 123000,
        realizedPnl: 0,
      });
      expect(await db.orderEvents(order.id)).toEqual(['-> OPEN', 'OPEN -> EXECUTED']);
    },
  );

  test('BUY LIMIT fills at the limit price when the market gaps below it', async ({
    loginAs,
    hooks,
  }) => {
    const trader = await loginAs(users.trader1.username);
    const order = await trader.place(orders.limitBuy('NOVX', 10, 123000));

    await hooks.setPrice('NOVX', 121000);

    expect(await trader.order(order.id)).toMatchObject({ status: 'EXECUTED', fillPrice: 123000 });
  });

  test('BUY LIMIT at or above the market executes immediately at the limit price', async ({
    loginAs,
    db,
  }) => {
    const trader = await loginAs(users.trader1.username);

    const order = await trader.place(orders.limitBuy('NOVX', 10, 126000));

    expect(order).toMatchObject({ status: 'EXECUTED', fillPrice: 126000, blocked: 0 });
    expect(await trader.funds()).toEqual({ availablePaise: 8_740_000, blockedPaise: 0 });
    expect(await db.orderEvents(order.id)).toEqual(['-> OPEN', 'OPEN -> EXECUTED']);
  });

  test('SELL LIMIT above the market rests as OPEN and blocks no money', async ({ loginAs, db }) => {
    const holder = await loginAs(users.holder1.username);

    const order = await holder.place(orders.limitSell('NOVX', 4, 130000));

    expect(order).toMatchObject({ status: 'OPEN', blocked: 0 });
    expect(await holder.funds()).toEqual({
      availablePaise: users.holder1.availablePaise,
      blockedPaise: 0,
    });
    expect((await db.holding(users.holder1.username, 'NOVX'))!.qty).toBe(10);
  });

  test(
    'SELL LIMIT executes when the price rises to the limit',
    { tag: '@critical' },
    async ({ loginAs, hooks, db }) => {
      const holder = await loginAs(users.holder1.username);
      const order = await holder.place(orders.limitSell('NOVX', 4, 130000));

      await hooks.setPrice('NOVX', 129995);
      expect((await holder.order(order.id)).status, 'one tick below the limit').toBe('OPEN');

      await hooks.setPrice('NOVX', 130000);
      expect(await holder.order(order.id)).toMatchObject({ status: 'EXECUTED', fillPrice: 130000 });
      expect(await holder.funds()).toEqual({ availablePaise: 5_520_000, blockedPaise: 0 });
      expect(await db.holding(users.holder1.username, 'NOVX')).toEqual({
        qty: 6,
        avgPrice: 120000,
        realizedPnl: 40_000,
      });
    },
  );

  test('a price change on another symbol does not touch the order', async ({ loginAs, hooks }) => {
    const trader = await loginAs(users.trader1.username);
    const order = await trader.place(orders.limitBuy('NOVX', 10, 123000));

    await hooks.setPrice('ZENT', 40000);

    expect((await trader.order(order.id)).status).toBe('OPEN');
  });

  test('only orders whose limit is reached execute', async ({ loginAs, hooks }) => {
    const trader = await loginAs(users.trader1.username);
    const near = await trader.place(orders.limitBuy('NOVX', 1, 123000));
    const far = await trader.place(orders.limitBuy('NOVX', 1, 122000));

    await hooks.setPrice('NOVX', 123000);

    expect((await trader.order(near.id)).status).toBe('EXECUTED');
    expect((await trader.order(far.id)).status).toBe('OPEN');
    expect(await trader.funds(), 'far order still blocks 1220.00').toMatchObject({
      blockedPaise: 122_000,
    });
  });
});
