import { expect, test } from '../../fixtures';
import { orders } from '../../test-data/orders';
import { users } from '../../test-data/users';

test.describe('order list and lookup', { tag: '@orders' }, () => {
  test.beforeEach(async ({ hooks }) => {
    await hooks.pauseFeed();
  });

  test('lists only my orders, newest first', async ({ loginAs }) => {
    const mine = await loginAs(users.trader1.username);
    const theirs = await loginAs(users.trader2.username);
    const first = await mine.place(orders.limitBuy('NOVX', 1, 120000));
    await theirs.place(orders.limitBuy('NOVX', 1, 120000));
    const second = await mine.place(orders.limitBuy('ZENT', 1, 45000));

    expect((await mine.orders()).map((o) => o.id)).toEqual([second.id, first.id]);
  });

  test("another user's order is not found", { tag: '@auth' }, async ({ loginAs }) => {
    const owner = await loginAs(users.trader1.username);
    const other = await loginAs(users.trader2.username);
    const order = await owner.place(orders.limitBuy('NOVX', 1, 120000));

    expect((await other.getOrder(order.id)).status()).toBe(404);
  });

  test('order list requires a token', { tag: '@auth' }, async ({ request }) => {
    expect((await request.get('/orders')).status()).toBe(401);
  });
});
