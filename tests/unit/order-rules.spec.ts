import { expect, test } from '@playwright/test';
import {
  checkPrices,
  matchAction,
  newAveragePrice,
  parseOrder,
  type LiveOrder,
} from '../../app/src/market/orderRules';

const novx = { tickSizePaise: 5, prevClosePaise: 125000 };

test.describe('parseOrder', { tag: '@unit' }, () => {
  test('normalises a valid LIMIT order', () => {
    expect(
      parseOrder({ symbol: 'novx', side: 'BUY', type: 'LIMIT', qty: 3, price: 120000 }),
    ).toEqual({
      ok: true,
      input: {
        symbol: 'NOVX',
        side: 'BUY',
        type: 'LIMIT',
        qty: 3,
        price: 120000,
        triggerPrice: null,
      },
    });
  });

  test('treats a null price on a MARKET order as no price', () => {
    const result = parseOrder({
      symbol: 'NOVX',
      side: 'SELL',
      type: 'MARKET',
      qty: 1,
      price: null,
    });
    expect(result).toMatchObject({ ok: true, input: { price: null, triggerPrice: null } });
  });

  test('rejects a body that is not an object', () => {
    expect(parseOrder('BUY 10 NOVX')).toEqual({
      ok: false,
      error: 'request body must be a JSON object',
    });
    expect(parseOrder(null)).toMatchObject({ ok: false });
  });
});

test.describe('checkPrices', { tag: '@unit' }, () => {
  const base = { symbol: 'NOVX', qty: 1, triggerPrice: null } as const;

  test('accepts a valid SL on either side', () => {
    expect(
      checkPrices({ ...base, side: 'BUY', type: 'SL', price: 126500, triggerPrice: 126000 }, novx),
    ).toBeUndefined();
    expect(
      checkPrices({ ...base, side: 'SELL', type: 'SL', price: 123500, triggerPrice: 124000 }, novx),
    ).toBeUndefined();
  });

  test('accepts an SL whose trigger equals its price', () => {
    expect(
      checkPrices({ ...base, side: 'BUY', type: 'SL', price: 126000, triggerPrice: 126000 }, novx),
    ).toBeUndefined();
  });

  test('checks price before trigger price', () => {
    expect(
      checkPrices({ ...base, side: 'BUY', type: 'SL', price: 126001, triggerPrice: 126003 }, novx),
    ).toBe('price 126001 is not a multiple of tick size 5');
  });
});

test.describe('matchAction', { tag: '@unit' }, () => {
  const buyLimit: LiveOrder = { side: 'BUY', status: 'OPEN', price: 10000, triggerPrice: null };
  const sellLimit: LiveOrder = { side: 'SELL', status: 'OPEN', price: 10000, triggerPrice: null };
  const buySl: LiveOrder = {
    side: 'BUY',
    status: 'TRIGGER_PENDING',
    price: 10500,
    triggerPrice: 10000,
  };
  const sellSl: LiveOrder = {
    side: 'SELL',
    status: 'TRIGGER_PENDING',
    price: 9500,
    triggerPrice: 10000,
  };

  const cases = [
    { name: 'BUY LIMIT at its price', order: buyLimit, ltp: 10000, trigger: false, execute: true },
    {
      name: 'BUY LIMIT one tick above',
      order: buyLimit,
      ltp: 10005,
      trigger: false,
      execute: false,
    },
    {
      name: 'SELL LIMIT at its price',
      order: sellLimit,
      ltp: 10000,
      trigger: false,
      execute: true,
    },
    {
      name: 'SELL LIMIT one tick below',
      order: sellLimit,
      ltp: 9995,
      trigger: false,
      execute: false,
    },
    { name: 'BUY SL below trigger', order: buySl, ltp: 9995, trigger: false, execute: false },
    { name: 'BUY SL at trigger', order: buySl, ltp: 10000, trigger: true, execute: true },
    { name: 'BUY SL above its limit', order: buySl, ltp: 10505, trigger: true, execute: false },
    { name: 'SELL SL above trigger', order: sellSl, ltp: 10005, trigger: false, execute: false },
    { name: 'SELL SL at trigger', order: sellSl, ltp: 10000, trigger: true, execute: true },
    { name: 'SELL SL below its limit', order: sellSl, ltp: 9495, trigger: true, execute: false },
  ];
  for (const { name, order, ltp, trigger, execute } of cases) {
    test(`${name} (ltp ${ltp})`, () => {
      expect(matchAction(order, ltp)).toEqual({ trigger, execute });
    });
  }
});

test.describe('newAveragePrice', { tag: '@unit' }, () => {
  const cases = [
    { held: [0, 0], bought: [1, 10000], expected: 10000 }, // first buy
    { held: [1, 10000], bought: [2, 10005], expected: 10003 }, // 10003.33 rounds down
    { held: [3, 10003], bought: [1, 10010], expected: 10005 }, // 10004.75 rounds up
    { held: [1, 10000], bought: [1, 10001], expected: 10001 }, // exactly .5 rounds up
  ];
  for (const { held, bought, expected } of cases) {
    test(`${held[0]} @ ${held[1]} + ${bought[0]} @ ${bought[1]} averages ${expected}`, () => {
      expect(newAveragePrice(held[0]!, held[1]!, bought[0]!, bought[1]!)).toBe(expected);
    });
  }
});
