import { expect, test } from '../fixtures';
import { orders } from '../test-data/orders';
import { users } from '../test-data/users';

// These tests fire many requests for the same user at once. They only pass if every funds and
// holdings change is serialised by the funds row lock (SELECT ... FOR UPDATE).
test.describe('concurrent orders', { tag: ['@concurrency', '@critical', '@funds'] }, () => {
  test.beforeEach(async ({ hooks }) => {
    await hooks.pauseFeed();
  });

  test(
    'parallel buys never spend more than the available funds',
    { tag: '@bug-no-row-lock' },
    async ({ loginAs, db }) => {
      const trader = await loginAs(users.lowfunds.username);
      // Each order blocks 62.50; lowfunds has 500.00, so exactly 8 fit.
      const responses = await Promise.all(
        Array.from({ length: 12 }, () => trader.placeOrder(orders.limitBuy('SOLR', 1, 6250))),
      );
      const statuses = responses.map((r) => r.status());

      expect(statuses.filter((s) => s === 201).length, `statuses: ${statuses}`).toBe(8);
      expect(statuses.filter((s) => s === 422).length, `statuses: ${statuses}`).toBe(4);
      expect(await db.funds(users.lowfunds.username)).toEqual({ available: 0, blocked: 50_000 });
    },
  );

  test('parallel cancels of one order succeed once and release the block once', async ({
    loginAs,
  }) => {
    const trader = await loginAs(users.trader1.username);
    const order = await trader.place(orders.limitBuy('NOVX', 10, 123000));

    const responses = await Promise.all(
      Array.from({ length: 5 }, () => trader.cancelOrder(order.id)),
    );
    const statuses = responses.map((r) => r.status()).sort();

    expect(statuses, `cancel statuses for order ${order.id}`).toEqual([200, 409, 409, 409, 409]);
    expect(await trader.funds()).toEqual({
      availablePaise: users.trader1.availablePaise,
      blockedPaise: 0,
    });
  });

  test(
    'parallel sells never sell more shares than held',
    { tag: '@bug-no-row-lock' },
    async ({ loginAs, db }) => {
      const holder = await loginAs(users.holder1.username);
      // holder1 holds 10 NOVX; 8 sells of 2 means exactly 5 can execute.
      const responses = await Promise.all(
        Array.from({ length: 8 }, () => holder.placeOrder(orders.marketSell('NOVX', 2))),
      );
      const statuses = responses.map((r) => r.status());

      expect(statuses.filter((s) => s === 201).length, `statuses: ${statuses}`).toBe(5);
      // The rest must be clean business rejections, not server errors from a failed update.
      const rejected = responses.filter((r) => r.status() === 422);
      expect(rejected.length, `statuses: ${statuses}`).toBe(3);
      for (const res of rejected) {
        expect((await res.json()).error).toBe('insufficient holdings: selling 2 NOVX, sellable 0');
      }
      expect((await db.holding(users.holder1.username, 'NOVX'))!.qty).toBe(0);
      const ledger = await db.fundsLedger(users.holder1.username, users.holder1.availablePaise);
      expect(ledger.actual).toBe(ledger.expected);
    },
  );

  test('cancel racing with execution ends in exactly one outcome', async ({
    loginAs,
    hooks,
    db,
  }) => {
    const trader = await loginAs(users.trader1.username);

    for (let round = 1; round <= 5; round++) {
      await hooks.setPrice('NOVX', 125000);
      const order = await trader.place(orders.limitBuy('NOVX', 1, 123000));

      const [cancel] = await Promise.all([
        trader.cancelOrder(order.id),
        hooks.setPrice('NOVX', 123000),
      ]);
      const final = await trader.order(order.id);
      const trades = await db.trades(order.id);

      if (cancel.status() === 200) {
        expect(final.status, `round ${round}: cancelled`).toBe('CANCELLED');
        expect(trades, `round ${round}: a cancelled order has no trade`).toEqual([]);
      } else {
        expect(cancel.status(), `round ${round}: cancel lost the race`).toBe(409);
        expect(final.status, `round ${round}: executed`).toBe('EXECUTED');
        expect(trades).toHaveLength(1);
      }
    }

    const funds = await db.funds(users.trader1.username);
    expect(funds.blocked, 'nothing may stay blocked').toBe(0);
    const ledger = await db.fundsLedger(users.trader1.username, users.trader1.availablePaise);
    expect(ledger.actual).toBe(ledger.expected);
  });
});
