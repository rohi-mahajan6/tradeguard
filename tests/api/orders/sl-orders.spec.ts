import { expect, test } from '../../fixtures';
import { orders } from '../../test-data/orders';
import { users } from '../../test-data/users';

// NOVX starts at 125000. A BUY SL triggers when the price rises to the trigger, then works as a
// BUY LIMIT at its price. A SELL SL triggers when the price falls to the trigger, then works as
// a SELL LIMIT at its price.
test.describe('stop-loss orders', { tag: ['@orders', '@funds'] }, () => {
  test.beforeEach(async ({ hooks }) => {
    await hooks.pauseFeed();
  });

  test.describe('BUY SL (trigger 1260.00, limit 1265.00)', () => {
    const buySl = orders.slBuy('NOVX', 10, 126500, 126000);

    test('is placed as TRIGGER_PENDING and blocks qty x limit price', async ({ loginAs, db }) => {
      const trader = await loginAs(users.trader1.username);
      const order = await trader.place(buySl);

      expect(order).toMatchObject({ status: 'TRIGGER_PENDING', blocked: 1_265_000 });
      expect(await trader.funds()).toEqual({
        availablePaise: 8_735_000,
        blockedPaise: 1_265_000,
      });
      expect(await db.orderEvents(order.id)).toEqual(['-> TRIGGER_PENDING']);
    });

    test('stays pending while the price is below the trigger', async ({ loginAs, hooks }) => {
      const trader = await loginAs(users.trader1.username);
      const order = await trader.place(buySl);

      await hooks.setPrice('NOVX', 125995);

      expect((await trader.order(order.id)).status).toBe('TRIGGER_PENDING');
    });

    test(
      'triggers and executes on the same tick when the price is between trigger and limit',
      {
        tag: '@critical',
      },
      async ({ loginAs, hooks, db }) => {
        const trader = await loginAs(users.trader1.username);
        const order = await trader.place(buySl);

        await hooks.setPrice('NOVX', 126000);

        expect(await trader.order(order.id)).toMatchObject({
          status: 'EXECUTED',
          fillPrice: 126500,
          blocked: 0,
        });
        expect(await db.orderEvents(order.id)).toEqual([
          '-> TRIGGER_PENDING',
          'TRIGGER_PENDING -> OPEN',
          'OPEN -> EXECUTED',
        ]);
        expect(await trader.funds()).toEqual({ availablePaise: 8_735_000, blockedPaise: 0 });
      },
    );

    test('triggers but waits as OPEN when the price gaps above the limit', async ({
      loginAs,
      hooks,
      db,
    }) => {
      const trader = await loginAs(users.trader1.username);
      const order = await trader.place(buySl);

      await hooks.setPrice('NOVX', 127000);
      expect(await trader.order(order.id)).toMatchObject({ status: 'OPEN', blocked: 1_265_000 });

      await hooks.setPrice('NOVX', 126500);
      expect((await trader.order(order.id)).status).toBe('EXECUTED');
      expect(await db.orderEvents(order.id)).toEqual([
        '-> TRIGGER_PENDING',
        'TRIGGER_PENDING -> OPEN',
        'OPEN -> EXECUTED',
      ]);
    });
  });

  test.describe('SELL SL (trigger 1240.00, limit 1235.00)', () => {
    const sellSl = orders.slSell('NOVX', 10, 123500, 124000);

    test('is placed as TRIGGER_PENDING and blocks no money', async ({ loginAs }) => {
      const holder = await loginAs(users.holder1.username);
      const order = await holder.place(sellSl);

      expect(order).toMatchObject({ status: 'TRIGGER_PENDING', blocked: 0 });
      expect(await holder.funds()).toEqual({
        availablePaise: users.holder1.availablePaise,
        blockedPaise: 0,
      });
    });

    test('stays pending while the price is above the trigger', async ({ loginAs, hooks }) => {
      const holder = await loginAs(users.holder1.username);
      const order = await holder.place(sellSl);

      await hooks.setPrice('NOVX', 124005);

      expect((await holder.order(order.id)).status).toBe('TRIGGER_PENDING');
    });

    test(
      'triggers and executes at the limit price when the price falls to the trigger',
      {
        tag: '@critical',
      },
      async ({ loginAs, hooks, db }) => {
        const holder = await loginAs(users.holder1.username);
        const order = await holder.place(sellSl);

        await hooks.setPrice('NOVX', 124000);

        expect(await holder.order(order.id)).toMatchObject({
          status: 'EXECUTED',
          fillPrice: 123500,
        });
        expect(await holder.funds(), 'available = 50000.00 + 10 x 1235.00').toEqual({
          availablePaise: 6_235_000,
          blockedPaise: 0,
        });
        expect(
          await db.holding(users.holder1.username, 'NOVX'),
          'realized = 10 x (1235 - 1200)',
        ).toEqual({ qty: 0, avgPrice: 120000, realizedPnl: 35_000 });
      },
    );

    test('triggers but waits as OPEN when the price gaps below the limit', async ({
      loginAs,
      hooks,
    }) => {
      const holder = await loginAs(users.holder1.username);
      const order = await holder.place(sellSl);

      await hooks.setPrice('NOVX', 123000);
      expect((await holder.order(order.id)).status).toBe('OPEN');

      await hooks.setPrice('NOVX', 123500);
      expect((await holder.order(order.id)).status).toBe('EXECUTED');
    });
  });

  test('SL whose trigger is already passed at placement is triggered straight away', async ({
    loginAs,
    db,
  }) => {
    const trader = await loginAs(users.trader1.username);
    // Price 1250.00 is above the trigger 1240.00 but also above the limit 1245.00.
    const order = await trader.place(orders.slBuy('NOVX', 1, 124500, 124000));

    expect(order.status).toBe('OPEN');
    expect(await db.orderEvents(order.id)).toEqual([
      '-> TRIGGER_PENDING',
      'TRIGGER_PENDING -> OPEN',
    ]);
  });

  test('SL that is fully marketable at placement executes straight away', async ({ loginAs }) => {
    const trader = await loginAs(users.trader1.username);
    const order = await trader.place(orders.slBuy('NOVX', 1, 125000, 124000));
    expect(order).toMatchObject({ status: 'EXECUTED', fillPrice: 125000 });
  });
});
