import { expect, test } from '../fixtures';
import { orders } from '../test-data/orders';
import { seed } from '../test-data/seed';
import { users } from '../test-data/users';

// The invariant check runs after every test. These tests corrupt the database on purpose to prove
// the check notices, then reset so the after-test check sees clean data again.
test.describe('database invariant checker', { tag: ['@db', '@funds'] }, () => {
  test.beforeEach(async ({ hooks }) => {
    await hooks.pauseFeed();
  });

  test.afterEach(async ({ hooks }) => {
    await hooks.reset();
  });

  test('finds nothing wrong in freshly seeded data', async ({ db }) => {
    expect(await db.violations(seed)).toEqual([]);
  });

  test('catches blocked funds that no order accounts for', async ({ db }) => {
    await db.execute(
      `UPDATE funds SET blocked_paise = blocked_paise + 1
       WHERE user_id = (SELECT id FROM users WHERE username = $1)`,
      [users.trader1.username],
    );

    expect(await db.violations(seed)).toContain(
      'user blocked funds equal the sum of their live order blocks: ' +
        'user trader1: funds.blocked 1 but live orders block 0',
    );
  });

  test('catches a status change that is not allowed', async ({ loginAs, db }) => {
    const trader = await loginAs(users.trader1.username);
    const order = await trader.place(orders.limitBuy('NOVX', 1, 120000));
    await trader.cancelOrder(order.id);
    await db.execute(
      `INSERT INTO order_events (order_id, from_status, to_status) VALUES ($1, 'CANCELLED', 'OPEN')`,
      [order.id],
    );

    const violations = await db.violations(seed);
    expect(violations).toContain(
      `every status change is an allowed transition: order ${order.id}: CANCELLED -> OPEN is not an allowed transition`,
    );
    expect(violations).toContain(
      `the last event matches the order status: order ${order.id} is CANCELLED but its last event is OPEN`,
    );
  });

  test('catches an executed order whose trade is missing', async ({ loginAs, db }) => {
    const trader = await loginAs(users.trader1.username);
    const order = await trader.place(orders.marketBuy('NOVX', 2));
    await db.execute('DELETE FROM trades WHERE order_id = $1', [order.id]);

    const violations = await db.violations(seed);
    expect(violations).toContain(
      `EXECUTED orders have exactly one trade and no other order has any: order ${order.id} is EXECUTED with 0 trades`,
    );
    expect(violations).toContain(
      'available + blocked equals the seeded funds plus sells minus buys: ' +
        'user trader1: available + blocked is 9750000, trades say 10000000',
    );
  });

  test('catches a holding that changed without a trade', async ({ db }) => {
    await db.execute(
      `UPDATE holdings SET qty = qty + 1
       WHERE symbol = 'NOVX' AND user_id = (SELECT id FROM users WHERE username = $1)`,
      [users.holder1.username],
    );

    expect(await db.violations(seed)).toContain(
      'holdings equal the seeded qty plus buys minus sells: user holder1 NOVX: holds 11, seed + trades say 10',
    );
  });
});
