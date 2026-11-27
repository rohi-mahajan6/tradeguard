import jwt from 'jsonwebtoken';
import { expect, test } from '../fixtures';
import { env } from '../helpers/env';
import { INVALID_LOGIN_MESSAGE, users } from '../test-data/users';

function base64url(value: object): string {
  return Buffer.from(JSON.stringify(value)).toString('base64url');
}

test.describe('login', { tag: '@auth' }, () => {
  test(
    'valid credentials return a token that works on /me',
    {
      tag: ['@smoke', '@critical'],
    },
    async ({ api }) => {
      const res = await api.login(users.trader1.username, env.seedPassword);
      expect(res.status()).toBe(200);
      const { token } = await res.json();

      const payload = jwt.decode(token) as jwt.JwtPayload;
      expect(payload.exp, 'token must carry an expiry').toBeGreaterThan(payload.iat!);

      const me = await api.me(token);
      expect(me.status()).toBe(200);
      expect(await me.json()).toEqual({
        id: expect.any(Number),
        username: users.trader1.username,
        funds: { availablePaise: users.trader1.availablePaise, blockedPaise: 0 },
      });
    },
  );

  test('each seeded user sees their own funds on /me', async ({ api }) => {
    for (const user of Object.values(users)) {
      const token = await api.tokenFor(user.username);
      const body = await (await api.me(token)).json();
      expect(body.username).toBe(user.username);
      expect(body.funds.availablePaise, `available funds for ${user.username}`).toBe(
        user.availablePaise,
      );
    }
  });

  test('wrong password returns 401', { tag: '@critical' }, async ({ api }) => {
    const res = await api.login(users.trader1.username, 'not-the-password');
    expect(res.status()).toBe(401);
    expect(await res.json()).toEqual({ error: INVALID_LOGIN_MESSAGE });
  });

  test('unknown user gets exactly the same response as a wrong password', async ({ api }) => {
    const unknown = await api.login('no-such-user', 'whatever');
    const wrong = await api.login(users.trader1.username, 'whatever');
    expect(unknown.status()).toBe(wrong.status());
    expect(await unknown.json()).toEqual(await wrong.json());
  });

  const badBodies = [
    { name: 'empty body', body: {} },
    { name: 'missing password', body: { username: 'trader1' } },
    { name: 'missing username', body: { password: 'Test@123' } },
    { name: 'empty strings', body: { username: '', password: '' } },
    { name: 'non-string values', body: { username: 1, password: true } },
  ];
  for (const { name, body } of badBodies) {
    test(`returns 400 for ${name}`, async ({ api }) => {
      const res = await api.login(body.username, body.password);
      expect(res.status()).toBe(400);
      expect(await res.json()).toEqual({ error: 'username and password are required' });
    });
  }

  test('returns 400 for a body that is not valid JSON', async ({ api }) => {
    const res = await api.loginRaw('{"username": "trader1",');
    expect(res.status()).toBe(400);
    expect(await res.json()).toEqual({ error: 'request body is not valid JSON' });
  });
});

test.describe('protected routes', { tag: '@auth' }, () => {
  test('/me without a token returns 401', { tag: '@smoke' }, async ({ api }) => {
    const res = await api.me();
    expect(res.status()).toBe(401);
    expect(await res.json()).toEqual({ error: 'missing bearer token' });
  });

  test('/me with a non-bearer scheme returns 401', async ({ api }) => {
    const token = await api.tokenFor(users.trader1.username);
    const res = await api.me(undefined, { Authorization: `Basic ${token}` });
    expect(res.status()).toBe(401);
  });

  test(
    'expired token is rejected',
    { tag: ['@critical', '@bug-token-no-expiry'] },
    async ({ api }) => {
      const now = Math.floor(Date.now() / 1000);
      const expired = jwt.sign({ sub: '1', iat: now - 120, exp: now - 60 }, env.jwtSecret);
      const res = await api.me(expired);
      expect(res.status()).toBe(401);
      expect((await res.json()).error).toBe('token rejected: jwt expired');
    },
  );

  test('token with a changed user id is rejected', { tag: '@critical' }, async ({ api }) => {
    const token = await api.tokenFor(users.trader1.username);
    const [header, payload, signature] = token.split('.');
    const claims = JSON.parse(Buffer.from(payload!, 'base64url').toString());
    const tampered = `${header}.${base64url({ ...claims, sub: '2' })}.${signature}`;

    const res = await api.me(tampered);
    expect(res.status()).toBe(401);
    expect((await res.json()).error).toBe('token rejected: invalid signature');
  });

  test('token signed with another secret is rejected', async ({ api }) => {
    const forged = jwt.sign({ sub: '1' }, 'some-other-secret', { expiresIn: '5m' });
    const res = await api.me(forged);
    expect(res.status()).toBe(401);
    expect((await res.json()).error).toBe('token rejected: invalid signature');
  });

  test('unsigned token (alg none) is rejected', async ({ api }) => {
    const now = Math.floor(Date.now() / 1000);
    const unsigned = `${base64url({ alg: 'none', typ: 'JWT' })}.${base64url({ sub: '1', exp: now + 300 })}.`;
    const res = await api.me(unsigned);
    expect(res.status()).toBe(401);
  });

  test('malformed token is rejected', async ({ api }) => {
    const res = await api.me('not.a.token');
    expect(res.status()).toBe(401);
  });
});
