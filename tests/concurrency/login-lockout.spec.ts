import { expect, test } from '../fixtures';
import { MAX_FAILED_LOGINS, users } from '../test-data/users';

const PARALLEL_ATTEMPTS = 10;

test(
  'parallel wrong passwords lock the account after exactly 5 counted failures',
  {
    tag: ['@critical', '@auth', '@concurrency'],
  },
  async ({ api, db }) => {
    const { username } = users.trader1;

    const responses = await Promise.all(
      Array.from({ length: PARALLEL_ATTEMPTS }, () => api.login(username, 'wrong-password')),
    );
    const statuses = responses.map((r) => r.status());
    const count = (status: number) => statuses.filter((s) => s === status).length;

    // If two requests read the same failed_logins value, one update is lost, the counter falls
    // behind and more than 4 attempts get a plain 401. The row lock makes them count one at a time.
    expect(count(401), `401s in ${statuses.join(',')}`).toBe(MAX_FAILED_LOGINS - 1);
    expect(count(423), `423s in ${statuses.join(',')}`).toBe(
      PARALLEL_ATTEMPTS - (MAX_FAILED_LOGINS - 1),
    );
    expect(await db.loginState(username)).toEqual({
      failedLogins: MAX_FAILED_LOGINS,
      locked: true,
    });
  },
);
