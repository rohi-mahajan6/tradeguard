import { expect, test } from '../fixtures/ui';
import { orders } from '../test-data/orders';
import { users } from '../test-data/users';

test.describe('orders page', { tag: ['@ui', '@orders'] }, () => {
  test.beforeEach(async ({ hooks }) => {
    await hooks.pauseFeed();
  });

  test('shows an empty state before any order', async ({ ordersPage }) => {
    await ordersPage.goto();
    await expect(ordersPage.empty).toBeVisible();
  });

  test(
    'cancelling an open order from the table releases the funds',
    {
      tag: ['@bug-cancel-no-release', '@smoke', '@critical', '@funds'],
    },
    async ({ loginAs, ordersPage }) => {
      const trader = await loginAs(users.trader1.username);
      const order = await trader.place(orders.limitBuy('NOVX', 10, 123000));

      await ordersPage.goto();
      await expect(ordersPage.status(order.id)).toHaveText('OPEN');
      await expect(ordersPage.header.fundsBlocked).toHaveText('12300.00');

      await ordersPage.cancel(order.id);

      await expect(ordersPage.message).toHaveText(`Order ${order.id} cancelled`);
      await expect(ordersPage.status(order.id)).toHaveText('CANCELLED');
      await expect(ordersPage.cancelButton(order.id)).toHaveCount(0);
      await expect(ordersPage.header.fundsAvailable).toHaveText('100000.00');
      await expect(ordersPage.header.fundsBlocked).toHaveText('0.00');
    },
  );

  test(
    'status updates on its own when the price executes the order',
    {
      tag: '@critical',
    },
    async ({ loginAs, hooks, ordersPage }) => {
      const trader = await loginAs(users.trader1.username);
      const order = await trader.place(orders.limitBuy('NOVX', 10, 123000));
      await ordersPage.goto();
      await expect(ordersPage.status(order.id)).toHaveText('OPEN');

      await hooks.setPrice('NOVX', 123000);

      await expect(ordersPage.status(order.id)).toHaveText('EXECUTED');
      await expect(ordersPage.fill(order.id)).toHaveText('1230.00');
      await expect(ordersPage.cancelButton(order.id)).toHaveCount(0);
      await expect(ordersPage.header.fundsBlocked, 'block turned into the debit').toHaveText(
        '0.00',
      );
      await expect(ordersPage.header.fundsAvailable).toHaveText('87700.00');
    },
  );

  test('a TRIGGER_PENDING stop-loss can be cancelled from the table', async ({
    loginAs,
    ordersPage,
  }) => {
    const trader = await loginAs(users.trader1.username);
    const order = await trader.place(orders.slBuy('NOVX', 2, 126500, 126000));

    await ordersPage.goto();
    await expect(ordersPage.status(order.id)).toHaveText('TRIGGER_PENDING');
    await ordersPage.cancel(order.id);

    await expect(ordersPage.status(order.id)).toHaveText('CANCELLED');
    await expect(ordersPage.header.fundsBlocked).toHaveText('0.00');
  });

  test('a rejected order shows its reason and no cancel button', async ({
    loginAs,
    ordersPage,
  }) => {
    const trader = await loginAs(users.trader1.username);
    const res = await trader.placeOrder(orders.limitSell('NOVX', 1, 130000));
    const { order } = await res.json();

    await ordersPage.goto();

    await expect(ordersPage.status(order.id)).toHaveText('REJECTED');
    await expect(ordersPage.reason(order.id)).toHaveText(
      'insufficient holdings: selling 1 NOVX, sellable 0',
    );
    await expect(ordersPage.cancelButton(order.id)).toHaveCount(0);
  });
});
