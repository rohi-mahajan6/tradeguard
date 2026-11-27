import { expect, test } from '../../fixtures';
import { orders } from '../../test-data/orders';
import { users } from '../../test-data/users';

const startingFunds = { availablePaise: users.trader1.availablePaise, blockedPaise: 0 };

test.describe('cancel order', { tag: ['@orders', '@funds'] }, () => {
  test.beforeEach(async ({ hooks }) => {
    await hooks.pauseFeed();
  });

  test(
    'cancelling an OPEN BUY LIMIT releases exactly the blocked amount',
    {
      tag: ['@bug-cancel-no-release', '@smoke', '@critical'],
    },
    async ({ loginAs, db }) => {
      const trader = await loginAs(users.trader1.username);
      const order = await trader.place(orders.limitBuy('NOVX', 10, 123000));

      const res = await trader.cancelOrder(order.id);

      expect(res.status()).toBe(200);
      expect(await res.json()).toMatchObject({ id: order.id, status: 'CANCELLED', blocked: 0 });
      expect(await trader.funds(), `funds after cancelling order ${order.id}`).toEqual(
        startingFunds,
      );
      expect(await db.orderEvents(order.id)).toEqual(['-> OPEN', 'OPEN -> CANCELLED']);
    },
  );

  test(
    'cancelling twice fails with 409 and releases nothing the second time',
    {
      tag: '@critical',
    },
    async ({ loginAs }) => {
      const trader = await loginAs(users.trader1.username);
      const order = await trader.place(orders.limitBuy('NOVX', 10, 123000));
      await trader.cancelOrder(order.id);

      const second = await trader.cancelOrder(order.id);

      expect(second.status()).toBe(409);
      expect(await second.json()).toEqual({
        error: `order ${order.id} is CANCELLED and cannot be cancelled`,
      });
      expect(await trader.funds()).toEqual(startingFunds);
    },
  );

  test('cancelling a TRIGGER_PENDING SL releases its block', async ({ loginAs, db }) => {
    const trader = await loginAs(users.trader1.username);
    const order = await trader.place(orders.slBuy('NOVX', 10, 126500, 126000));

    expect((await trader.cancelOrder(order.id)).status()).toBe(200);

    expect(await trader.funds()).toEqual(startingFunds);
    expect(await db.orderEvents(order.id)).toEqual([
      '-> TRIGGER_PENDING',
      'TRIGGER_PENDING -> CANCELLED',
    ]);
  });

  test('a cancelled order does not execute when the price later reaches it', async ({
    loginAs,
    hooks,
    db,
  }) => {
    const trader = await loginAs(users.trader1.username);
    const order = await trader.place(orders.limitBuy('NOVX', 10, 123000));
    await trader.cancelOrder(order.id);

    await hooks.setPrice('NOVX', 123000);

    expect((await trader.order(order.id)).status).toBe('CANCELLED');
    expect(await db.trades(order.id)).toEqual([]);
    expect(await db.holding(users.trader1.username, 'NOVX')).toBeUndefined();
    expect(await trader.funds()).toEqual(startingFunds);
  });

  test('cancelling a SELL LIMIT makes the shares sellable again', async ({ loginAs }) => {
    const holder = await loginAs(users.holder1.username);
    const order = await holder.place(orders.limitSell('NOVX', 10, 130000));
    expect((await holder.placeOrder(orders.marketSell('NOVX', 1))).status()).toBe(422);

    await holder.cancelOrder(order.id);

    expect((await holder.place(orders.marketSell('NOVX', 10))).status).toBe('EXECUTED');
  });

  test('an EXECUTED order cannot be cancelled', async ({ loginAs }) => {
    const trader = await loginAs(users.trader1.username);
    const order = await trader.place(orders.marketBuy('NOVX', 1));

    const res = await trader.cancelOrder(order.id);

    expect(res.status()).toBe(409);
    expect((await res.json()).error).toBe(`order ${order.id} is EXECUTED and cannot be cancelled`);
  });

  test('a REJECTED order cannot be cancelled', async ({ loginAs }) => {
    const trader = await loginAs(users.lowfunds.username);
    const rejected = await trader.placeOrder(orders.limitBuy('NOVX', 1, 125000));
    const { order } = await rejected.json();

    const res = await trader.cancelOrder(order.id);

    expect(res.status()).toBe(409);
    expect((await res.json()).error).toBe(`order ${order.id} is REJECTED and cannot be cancelled`);
  });

  test("a user cannot cancel another user's order", { tag: '@auth' }, async ({ loginAs }) => {
    const owner = await loginAs(users.trader1.username);
    const other = await loginAs(users.trader2.username);
    const order = await owner.place(orders.limitBuy('NOVX', 10, 123000));

    const res = await other.cancelOrder(order.id);

    expect(res.status(), 'looks the same as an order that does not exist').toBe(404);
    expect((await owner.order(order.id)).status).toBe('OPEN');
    expect(await owner.funds()).toEqual({ availablePaise: 8_770_000, blockedPaise: 1_230_000 });
  });

  for (const id of ['999999', 'abc', '0', '-1']) {
    test(`cancelling order id ${id} returns 404`, async ({ loginAs }) => {
      const trader = await loginAs(users.trader1.username);
      expect((await trader.cancelOrder(id)).status()).toBe(404);
    });
  }
});
