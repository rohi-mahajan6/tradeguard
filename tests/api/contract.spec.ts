import { expect, test } from '../fixtures';
import { expectSchema } from '../helpers/schema';
import { orders } from '../test-data/orders';
import { MAX_FAILED_LOGINS, users } from '../test-data/users';

// Success bodies are schema-checked by the helpers in every test. This file covers the error
// bodies, which every failing route must return in the same { error } shape.
test.describe('API contract', { tag: '@contract' }, () => {
  test.beforeEach(async ({ hooks }) => {
    await hooks.pauseFeed();
  });

  test('instruments list matches the schema', { tag: '@smoke' }, async ({ api }) => {
    expectSchema(await (await api.instruments()).json(), 'instruments', 'GET /market/instruments');
  });

  test('every error status returns the same { error } body', async ({ api, loginAs, request }) => {
    for (let i = 0; i < MAX_FAILED_LOGINS; i++) await api.login(users.trader2.username, 'wrong');
    const trader = await loginAs(users.trader1.username);
    const executed = await trader.place(orders.marketBuy('NOVX', 1));

    const cases = [
      { route: 'POST /auth/login (400)', status: 400, res: await api.login('', '') },
      { route: 'POST /auth/login (401)', status: 401, res: await api.login('trader1', 'wrong') },
      { route: 'POST /auth/login (423)', status: 423, res: await api.login('trader2', 'x') },
      { route: 'GET /me (401)', status: 401, res: await api.me() },
      { route: 'GET /market/quote (404)', status: 404, res: await api.quote('FAKE') },
      { route: 'POST /orders (400)', status: 400, res: await trader.placeOrder({}) },
      { route: 'GET /orders/:id (404)', status: 404, res: await trader.getOrder(999999) },
      {
        route: 'POST /orders/:id/cancel (409)',
        status: 409,
        res: await trader.cancelOrder(executed.id),
      },
      { route: 'unknown route (404)', status: 404, res: await request.get('/no-such-route') },
    ];

    for (const { route, status, res } of cases) {
      expect(res.status(), route).toBe(status);
      expect(res.headers()['content-type'], `${route} content type`).toMatch(/application\/json/);
      expectSchema(await res.json(), 'error', route);
    }
  });

  test('a 422 rejection returns the error and the saved order', async ({ loginAs }) => {
    const trader = await loginAs(users.lowfunds.username);
    const res = await trader.placeOrder(orders.limitBuy('NOVX', 1, 125000));
    expect(res.status()).toBe(422);
    expectSchema(await res.json(), 'rejection', 'POST /orders (422)');
  });

  test('a body sent as plain text is rejected as malformed', async ({ loginAs, db }) => {
    const trader = await loginAs(users.trader1.username);
    const before = await db.orderCount();
    // Not JSON content, so the body parser leaves it unread and the route sees no object.
    const res = await trader.placeOrderRaw(
      JSON.stringify(orders.marketBuy('NOVX', 1)),
      'text/plain',
    );

    expect(res.status()).toBe(400);
    expect(await res.json()).toEqual({ error: 'request body must be a JSON object' });
    expect(await db.orderCount()).toBe(before);
  });
});
