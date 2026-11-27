import { expect, test } from '../../fixtures';
import { orders } from '../../test-data/orders';
import { users } from '../../test-data/users';

// Business-rule failures are answered with 422 and saved as REJECTED with a reason.
test.describe('order rejections', { tag: ['@orders', '@funds'] }, () => {
  test.beforeEach(async ({ hooks }) => {
    await hooks.pauseFeed();
  });

  test(
    'insufficient funds returns 422 and saves a REJECTED order with the reason',
    {
      tag: ['@smoke', '@critical'],
    },
    async ({ loginAs, db }) => {
      const trader = await loginAs(users.lowfunds.username);

      const res = await trader.placeOrder(orders.limitBuy('NOVX', 1, 125000));

      expect(res.status()).toBe(422);
      const reason = 'insufficient funds: need 125000, available 50000';
      const body = await res.json();
      expect(body).toMatchObject({
        error: reason,
        order: { status: 'REJECTED', rejectReason: reason, blocked: 0 },
      });
      expect(await db.orderStatus(body.order.id)).toEqual({ status: 'REJECTED', blocked: 0 });
      expect(await db.orderEvents(body.order.id)).toEqual(['-> REJECTED']);
      expect(await trader.funds(), 'funds must not change').toEqual({
        availablePaise: users.lowfunds.availablePaise,
        blockedPaise: 0,
      });
    },
  );

  test('MARKET BUY checks funds against the current price', async ({ loginAs }) => {
    const trader = await loginAs(users.lowfunds.username);
    const res = await trader.placeOrder(orders.marketBuy('NOVX', 1));
    expect(res.status()).toBe(422);
    expect((await res.json()).error).toBe('insufficient funds: need 125000, available 50000');
  });

  test('an order costing exactly the available funds is accepted', async ({ loginAs }) => {
    const trader = await loginAs(users.lowfunds.username);

    // 8 x 62.50 = 500.00, all lowfunds has. SOLR is at 72.90, so the order rests.
    const order = await trader.place(orders.limitBuy('SOLR', 8, 6250));
    expect(order.status).toBe('OPEN');
    expect(await trader.funds()).toEqual({ availablePaise: 0, blockedPaise: 50_000 });

    const oneMore = await trader.placeOrder(orders.limitBuy('SOLR', 1, 5835));
    expect(oneMore.status()).toBe(422);
    expect((await oneMore.json()).error).toBe('insufficient funds: need 5835, available 0');
  });

  test('blocked funds cannot be spent by another order', async ({ loginAs }) => {
    const trader = await loginAs(users.trader1.username);
    await trader.place(orders.limitBuy('NOVX', 70, 120000));

    const res = await trader.placeOrder(orders.limitBuy('NOVX', 20, 120000));

    expect(res.status()).toBe(422);
    expect((await res.json()).error).toBe('insufficient funds: need 2400000, available 1600000');
  });

  test('selling more than held returns 422', { tag: '@critical' }, async ({ loginAs, db }) => {
    const holder = await loginAs(users.holder1.username);

    const res = await holder.placeOrder(orders.marketSell('NOVX', 11));

    expect(res.status()).toBe(422);
    expect((await res.json()).error).toBe('insufficient holdings: selling 11 NOVX, sellable 10');
    expect((await db.holding(users.holder1.username, 'NOVX'))!.qty).toBe(10);
  });

  test('selling a symbol not held returns 422', async ({ loginAs }) => {
    const trader = await loginAs(users.trader1.username);
    const res = await trader.placeOrder(orders.limitSell('NOVX', 1, 130000));
    expect(res.status()).toBe(422);
    expect((await res.json()).error).toBe('insufficient holdings: selling 1 NOVX, sellable 0');
  });

  test('shares in open SELL orders cannot be sold again', async ({ loginAs }) => {
    const holder = await loginAs(users.holder1.username);
    await holder.place(orders.limitSell('NOVX', 6, 130000));

    const tooMany = await holder.placeOrder(orders.limitSell('NOVX', 5, 131000));
    expect(tooMany.status()).toBe(422);
    expect((await tooMany.json()).error).toBe('insufficient holdings: selling 5 NOVX, sellable 4');

    expect((await holder.place(orders.limitSell('NOVX', 4, 131000))).status).toBe('OPEN');
  });

  test('rejected orders show up in the order list with their reason', async ({ loginAs }) => {
    const trader = await loginAs(users.lowfunds.username);
    const { order } = await (await trader.placeOrder(orders.limitBuy('NOVX', 1, 125000))).json();

    const list = await trader.orders();
    expect(list.map((o) => o.id)).toContain(order.id);
    expect(await trader.order(order.id)).toMatchObject({
      status: 'REJECTED',
      rejectReason: 'insufficient funds: need 125000, available 50000',
    });
  });
});
