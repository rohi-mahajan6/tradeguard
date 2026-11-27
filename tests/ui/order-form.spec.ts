import { expect, test } from '../fixtures/ui';
import { users } from '../test-data/users';

test.describe('order form', { tag: ['@ui', '@orders'] }, () => {
  test.beforeEach(async ({ hooks, marketPage }) => {
    await hooks.pauseFeed();
    await marketPage.goto();
  });

  test('shows price only for LIMIT and SL, and trigger only for SL', async ({ marketPage }) => {
    const form = marketPage.orderForm;

    await form.type.selectOption('LIMIT');
    await expect(form.price).toBeVisible();
    await expect(form.trigger).toBeHidden();

    await form.type.selectOption('MARKET');
    await expect(form.price).toBeHidden();
    await expect(form.trigger).toBeHidden();

    await form.type.selectOption('SL');
    await expect(form.price).toBeVisible();
    await expect(form.trigger).toBeVisible();
  });

  test(
    'a BUY LIMIT below the market is accepted and blocks funds in the header',
    {
      tag: ['@smoke', '@critical', '@funds'],
    },
    async ({ marketPage }) => {
      await marketPage.orderForm.place({
        symbol: 'NOVX',
        side: 'BUY',
        type: 'LIMIT',
        qty: '10',
        price: '1230.00',
      });

      await expect(marketPage.orderForm.message).toHaveText(/^Order \d+ OPEN$/);
      await expect(marketPage.header.fundsAvailable).toHaveText('87700.00');
      await expect(marketPage.header.fundsBlocked).toHaveText('12300.00');
    },
  );

  test('a MARKET BUY executes at the current price', async ({ marketPage }) => {
    await marketPage.orderForm.place({ symbol: 'NOVX', side: 'BUY', type: 'MARKET', qty: '2' });

    await expect(marketPage.orderForm.message).toHaveText(/^Order \d+ EXECUTED at 1250\.00$/);
    await expect(marketPage.header.fundsAvailable).toHaveText('97500.00');
  });

  test('a price off the tick size shows the API validation error', async ({ marketPage, db }) => {
    const before = await db.orderCount();
    await marketPage.orderForm.place({
      symbol: 'NOVX',
      side: 'BUY',
      type: 'LIMIT',
      qty: '1',
      price: '1250.01',
    });

    await expect(marketPage.orderForm.message).toHaveText(
      'price 125001 is not a multiple of tick size 5',
    );
    await expect(marketPage.orderForm.message).toHaveClass(/\berror\b/);
    expect(await db.orderCount(), 'malformed order must not be saved').toBe(before);
  });

  test('a price that is not a number is caught before sending', async ({ marketPage, db }) => {
    const before = await db.orderCount();
    await marketPage.orderForm.place({
      symbol: 'NOVX',
      side: 'BUY',
      type: 'LIMIT',
      qty: '1',
      price: '12a',
    });

    await expect(marketPage.orderForm.message).toHaveText('Price must be an amount like 1250.05');
    expect(await db.orderCount()).toBe(before);
  });

  test(
    'a BUY SL is placed as TRIGGER_PENDING and blocks qty x limit price',
    {
      tag: '@funds',
    },
    async ({ marketPage, db }) => {
      await marketPage.orderForm.place({
        symbol: 'NOVX',
        side: 'BUY',
        type: 'SL',
        qty: '2',
        price: '1265.00',
        trigger: '1260.00',
      });

      await expect(marketPage.orderForm.message).toHaveText(/^Order \d+ TRIGGER_PENDING$/);
      await expect(marketPage.header.fundsBlocked).toHaveText('2530.00');
      await expect(marketPage.header.fundsAvailable).toHaveText('97470.00');
      // The rupee text typed into the form must reach the API as exact paise.
      const orderId = await marketPage.orderForm.placedOrderId();
      expect(await db.orderStatus(orderId)).toEqual({
        status: 'TRIGGER_PENDING',
        blocked: 253_000,
      });
    },
  );

  test('a trigger price that is not a number is caught before sending', async ({
    marketPage,
    db,
  }) => {
    const before = await db.orderCount();
    await marketPage.orderForm.place({
      symbol: 'NOVX',
      side: 'BUY',
      type: 'SL',
      qty: '1',
      price: '1265.00',
      trigger: '1260.999',
    });

    await expect(marketPage.orderForm.message).toHaveText(
      'Trigger price must be an amount like 1250.05',
    );
    expect(await db.orderCount()).toBe(before);
  });

  test('an invalid quantity shows the API message', async ({ marketPage }) => {
    await marketPage.orderForm.place({
      symbol: 'NOVX',
      side: 'BUY',
      type: 'LIMIT',
      qty: '0',
      price: '1250.00',
    });
    await expect(marketPage.orderForm.message).toHaveText(
      'qty must be a whole number from 1 to 10000',
    );
  });
});

test.describe('order form for a low-funds user', { tag: ['@ui', '@orders', '@funds'] }, () => {
  test.use({ user: users.lowfunds.username });

  test(
    'an order the user cannot afford shows the rejection reason',
    {
      tag: '@critical',
    },
    async ({ hooks, marketPage }) => {
      await hooks.pauseFeed();
      await marketPage.goto();

      await marketPage.orderForm.place({
        symbol: 'NOVX',
        side: 'BUY',
        type: 'LIMIT',
        qty: '1',
        price: '1250.00',
      });

      await expect(marketPage.orderForm.message).toHaveText(
        /^Order \d+ REJECTED: insufficient funds: need 125000, available 50000$/,
      );
      await expect(marketPage.header.fundsAvailable).toHaveText('500.00');
    },
  );
});
