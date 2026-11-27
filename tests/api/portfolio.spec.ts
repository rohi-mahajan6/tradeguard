import { expect, test } from '../fixtures';
import { orders } from '../test-data/orders';
import { users } from '../test-data/users';

// Each step: buy qty at price, then the expected average (nearest paise, halves up).
// (1 x 10000) / 1 = 10000; (10000 + 2 x 10005) / 3 = 10003.33 -> 10003;
// (3 x 10003 + 10010) / 4 = 10004.75 -> 10005.
const averageSteps = [
  { qty: 1, price: 10000, expectedAvg: 10000, expectedQty: 1 },
  { qty: 2, price: 10005, expectedAvg: 10003, expectedQty: 3 },
  { qty: 1, price: 10010, expectedAvg: 10005, expectedQty: 4 },
];

test.describe('portfolio', { tag: ['@portfolio', '@funds'] }, () => {
  test.beforeEach(async ({ hooks }) => {
    await hooks.pauseFeed();
  });

  test(
    'seeded holdings show average price, LTP and unrealized P&L',
    {
      tag: ['@bug-pnl-rounding', '@smoke', '@critical'],
    },
    async ({ loginAs }) => {
      const holder = await loginAs(users.holder1.username);

      expect(await holder.portfolio()).toEqual({
        positions: [
          // 10 x (1250.00 - 1200.00)
          {
            symbol: 'NOVX',
            qty: 10,
            avgPrice: 120000,
            ltp: 125000,
            unrealizedPnl: 50_000,
            realizedPnl: 0,
          },
          // 50 x (480.50 - 450.00)
          {
            symbol: 'ZENT',
            qty: 50,
            avgPrice: 45000,
            ltp: 48050,
            unrealizedPnl: 152_500,
            realizedPnl: 0,
          },
        ],
        totals: { unrealizedPnl: 202_500, realizedPnl: 0 },
      });
    },
  );

  test('unrealized P&L follows the price, including a loss', async ({ loginAs, hooks }) => {
    const holder = await loginAs(users.holder1.username);
    await hooks.setPrice('NOVX', 115000);

    const novx = (await holder.portfolio()).positions.find((p) => p.symbol === 'NOVX')!;
    expect(novx, '10 x (1150.00 - 1200.00)').toMatchObject({ ltp: 115000, unrealizedPnl: -50_000 });
  });

  test(
    'average price after several buys uses the documented rounding rule',
    {
      tag: '@critical',
    },
    async ({ loginAs, db }) => {
      const trader = await loginAs(users.trader1.username);

      for (const step of averageSteps) {
        // KAVI is at 98.75, so each of these limit buys fills straight away at its limit price.
        const order = await trader.place(orders.limitBuy('KAVI', step.qty, step.price));
        expect(order.fillPrice).toBe(step.price);
        expect(
          await db.holding(users.trader1.username, 'KAVI'),
          `after buying ${step.qty} @ ${step.price}`,
        ).toMatchObject({ qty: step.expectedQty, avgPrice: step.expectedAvg });
      }
    },
  );

  test('a partial sell realizes P&L and leaves the average unchanged', async ({
    loginAs,
    hooks,
  }) => {
    const holder = await loginAs(users.holder1.username);
    await hooks.setPrice('NOVX', 130000);
    await holder.place(orders.marketSell('NOVX', 4));

    const novx = (await holder.portfolio()).positions.find((p) => p.symbol === 'NOVX')!;
    expect(novx).toEqual({
      symbol: 'NOVX',
      qty: 6,
      avgPrice: 120000,
      ltp: 130000,
      unrealizedPnl: 60_000, // 6 x (1300 - 1200)
      realizedPnl: 40_000, // 4 x (1300 - 1200)
    });
  });

  test('a user with no holdings has an empty portfolio', async ({ loginAs }) => {
    const trader = await loginAs(users.trader1.username);
    expect(await trader.portfolio()).toEqual({
      positions: [],
      totals: { unrealizedPnl: 0, realizedPnl: 0 },
    });
  });

  test('portfolio requires a token', { tag: '@auth' }, async ({ request }) => {
    expect((await request.get('/portfolio')).status()).toBe(401);
  });
});
