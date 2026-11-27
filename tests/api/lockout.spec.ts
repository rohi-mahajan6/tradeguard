import { expect, test } from '../fixtures';
import { env } from '../helpers/env';
import {
  INVALID_LOGIN_MESSAGE,
  LOCKED_MESSAGE,
  MAX_FAILED_LOGINS,
  users,
} from '../test-data/users';

const WRONG_PASSWORD = 'wrong-password';

test.describe('account lockout', { tag: '@auth' }, () => {
  test(
    'account locks on the 5th failed attempt and stays locked for the right password',
    {
      tag: '@critical',
    },
    async ({ api, db }) => {
      const { username } = users.trader2;

      for (let attempt = 1; attempt < MAX_FAILED_LOGINS; attempt++) {
        const res = await api.login(username, WRONG_PASSWORD);
        expect(res.status(), `attempt ${attempt} should be a plain 401`).toBe(401);
        expect(await res.json()).toEqual({ error: INVALID_LOGIN_MESSAGE });
      }

      const lockingAttempt = await api.login(username, WRONG_PASSWORD);
      expect(lockingAttempt.status(), `attempt ${MAX_FAILED_LOGINS} should lock`).toBe(423);
      expect(await lockingAttempt.json()).toEqual({ error: LOCKED_MESSAGE });

      const rightPassword = await api.login(username, env.seedPassword);
      expect(rightPassword.status(), 'locked account must refuse the correct password').toBe(423);

      expect(await db.loginState(username)).toEqual({
        failedLogins: MAX_FAILED_LOGINS,
        locked: true,
      });
    },
  );

  test('a successful login resets the failed counter', async ({ api, db }) => {
    const { username } = users.trader1;
    for (let i = 0; i < MAX_FAILED_LOGINS - 1; i++) await api.login(username, WRONG_PASSWORD);
    expect((await db.loginState(username)).failedLogins).toBe(MAX_FAILED_LOGINS - 1);

    expect((await api.login(username, env.seedPassword)).status()).toBe(200);
    expect(await db.loginState(username)).toEqual({ failedLogins: 0, locked: false });

    // Without the reset, this next failure would be the 5th and lock the account.
    const next = await api.login(username, WRONG_PASSWORD);
    expect(next.status()).toBe(401);
  });

  test('locking one account does not affect other accounts', async ({ api, db }) => {
    for (let i = 0; i < MAX_FAILED_LOGINS; i++) {
      await api.login(users.trader2.username, WRONG_PASSWORD);
    }
    expect((await db.loginState(users.trader2.username)).locked).toBe(true);

    expect((await api.login(users.trader1.username, env.seedPassword)).status()).toBe(200);
    expect(await db.loginState(users.trader1.username)).toEqual({
      failedLogins: 0,
      locked: false,
    });
  });

  test('failed logins for an unknown user change no account', async ({ api, db }) => {
    const before = await db.allLoginStates();
    for (let i = 0; i < MAX_FAILED_LOGINS + 2; i++) {
      const res = await api.login('ghost-user', WRONG_PASSWORD);
      expect(res.status(), `unknown user attempt ${i + 1}`).toBe(401);
    }
    expect(await db.allLoginStates()).toEqual(before);
  });

  test('test reset unlocks a locked account', async ({ api, hooks, db }) => {
    const { username } = users.lowfunds;
    for (let i = 0; i < MAX_FAILED_LOGINS; i++) await api.login(username, WRONG_PASSWORD);
    expect((await db.loginState(username)).locked).toBe(true);

    await hooks.reset();

    expect((await api.login(username, env.seedPassword)).status()).toBe(200);
  });
});
