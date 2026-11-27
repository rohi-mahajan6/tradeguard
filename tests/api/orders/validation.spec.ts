import { expect, test } from '../../fixtures';
import { instrument } from '../../test-data/instruments';
import { MAX_QTY, orders } from '../../test-data/orders';
import { users } from '../../test-data/users';

const novx = instrument('NOVX');

// Malformed input is answered with 400 and never saved (see the HTTP API table in docs/architecture.md).
const invalidOrders = [
  {
    name: 'missing symbol',
    body: { side: 'BUY', type: 'LIMIT', qty: 1, price: 125000 },
    error: 'symbol is required',
  },
  {
    name: 'unknown symbol',
    body: orders.limitBuy('FAKE', 1, 125000),
    error: 'unknown symbol FAKE',
  },
  {
    name: 'invalid side',
    body: { ...orders.limitBuy('NOVX', 1, 125000), side: 'HOLD' },
    error: 'side must be BUY or SELL',
  },
  {
    name: 'invalid type',
    body: { ...orders.limitBuy('NOVX', 1, 125000), type: 'STOP' },
    error: 'type must be MARKET, LIMIT or SL',
  },
  {
    name: 'qty 0',
    body: orders.limitBuy('NOVX', 0, 125000),
    error: `qty must be a whole number from 1 to ${MAX_QTY}`,
  },
  {
    name: 'negative qty',
    body: orders.limitBuy('NOVX', -5, 125000),
    error: `qty must be a whole number from 1 to ${MAX_QTY}`,
  },
  {
    name: 'fractional qty',
    body: orders.limitBuy('NOVX', 1.5, 125000),
    error: `qty must be a whole number from 1 to ${MAX_QTY}`,
  },
  {
    name: 'qty as a string',
    body: { ...orders.limitBuy('NOVX', 1, 125000), qty: '10' },
    error: `qty must be a whole number from 1 to ${MAX_QTY}`,
  },
  {
    name: 'qty above the maximum',
    body: orders.limitBuy('NOVX', MAX_QTY + 1, 125000),
    error: `qty must be a whole number from 1 to ${MAX_QTY}`,
  },
  {
    name: 'MARKET with a price',
    body: { ...orders.marketBuy('NOVX', 1), price: 125000 },
    error: 'price is not allowed for MARKET orders',
  },
  {
    name: 'LIMIT without a price',
    body: { symbol: 'NOVX', side: 'BUY', type: 'LIMIT', qty: 1 },
    error: 'price is required for LIMIT and SL orders',
  },
  {
    name: 'price as a string',
    body: { ...orders.limitBuy('NOVX', 1, 125000), price: '1250.00' },
    error: 'price must be a positive integer in paise',
  },
  {
    name: 'price off tick',
    body: orders.limitBuy('NOVX', 1, 125001),
    error: 'price 125001 is not a multiple of tick size 5',
  },
  {
    name: 'price one tick above the upper circuit',
    body: orders.limitBuy('NOVX', 1, novx.upperCircuit + 5),
    error: `price ${novx.upperCircuit + 5} is outside circuit ${novx.lowerCircuit}-${novx.upperCircuit} for NOVX`,
  },
  {
    name: 'price one tick below the lower circuit',
    body: orders.limitBuy('NOVX', 1, novx.lowerCircuit - 5),
    error: `price ${novx.lowerCircuit - 5} is outside circuit ${novx.lowerCircuit}-${novx.upperCircuit} for NOVX`,
  },
  {
    name: 'SL without a trigger price',
    body: { symbol: 'NOVX', side: 'BUY', type: 'SL', qty: 1, price: 126000 },
    error: 'triggerPrice is required for SL orders',
  },
  {
    name: 'LIMIT with a trigger price',
    body: { ...orders.limitBuy('NOVX', 1, 125000), triggerPrice: 124000 },
    error: 'triggerPrice is only allowed for SL orders',
  },
  {
    name: 'trigger price off tick',
    body: orders.slBuy('NOVX', 1, 126000, 125998),
    error: 'triggerPrice 125998 is not a multiple of tick size 5',
  },
  {
    name: 'trigger price outside circuit',
    body: orders.slSell('NOVX', 1, 100000, novx.upperCircuit + 5),
    error: `triggerPrice ${novx.upperCircuit + 5} is outside circuit ${novx.lowerCircuit}-${novx.upperCircuit} for NOVX`,
  },
  {
    name: 'BUY SL with trigger above price',
    body: orders.slBuy('NOVX', 1, 126000, 126005),
    error: 'BUY SL needs triggerPrice <= price (got triggerPrice 126005, price 126000)',
  },
  {
    name: 'SELL SL with trigger below price',
    body: orders.slSell('NOVX', 1, 124000, 123995),
    error: 'SELL SL needs triggerPrice >= price (got triggerPrice 123995, price 124000)',
  },
];

test.describe('order validation', { tag: '@orders' }, () => {
  test.beforeEach(async ({ hooks }) => {
    await hooks.pauseFeed();
  });

  for (const { name, body, error } of invalidOrders) {
    test(`rejects ${name} with 400 and saves nothing`, async ({ loginAs, db }) => {
      const trader = await loginAs(users.trader1.username);
      const countBefore = await db.orderCount();

      const res = await trader.placeOrder(body);

      expect(res.status()).toBe(400);
      expect(await res.json()).toEqual({ error });
      expect(await db.orderCount(), 'a malformed order must not be saved').toBe(countBefore);
      expect(await db.funds(users.trader1.username)).toEqual({
        available: users.trader1.availablePaise,
        blocked: 0,
      });
    });
  }

  test('rejects a body that is not valid JSON with 400', async ({ loginAs }) => {
    const trader = await loginAs(users.trader1.username);
    const res = await trader.placeOrderRaw('{"symbol":');
    expect(res.status()).toBe(400);
    expect(await res.json()).toEqual({ error: 'request body is not valid JSON' });
  });

  test('requires a token', { tag: '@auth' }, async ({ request }) => {
    const res = await request.post('/orders', { data: orders.limitBuy('NOVX', 1, 125000) });
    expect(res.status()).toBe(401);
  });

  test('accepts qty at the maximum (then checks funds, not shape)', async ({ loginAs }) => {
    const trader = await loginAs(users.trader1.username);
    const res = await trader.placeOrder(orders.limitBuy('SOLR', MAX_QTY, 6000));
    // 10000 x 60.00 is more than trader1 has, so this passes validation and fails on funds.
    expect(res.status()).toBe(422);
    expect((await res.json()).error).toMatch(/^insufficient funds/);
  });

  test('accepts prices exactly at both circuit limits', async ({ loginAs }) => {
    const trader = await loginAs(users.trader1.username);
    const atLower = await trader.place(orders.limitBuy('NOVX', 1, novx.lowerCircuit));
    expect(atLower.status).toBe('OPEN');
    const atUpper = await trader.place(orders.limitBuy('NOVX', 1, novx.upperCircuit));
    // The upper limit is above the current price, so this buy fills straight away.
    expect(atUpper.status).toBe('EXECUTED');
  });

  test('accepts a lowercase symbol', async ({ loginAs }) => {
    const trader = await loginAs(users.trader1.username);
    const order = await trader.place(orders.limitBuy('novx', 1, novx.lowerCircuit));
    expect(order.symbol).toBe('NOVX');
  });
});
