import { expect, test as base } from '@playwright/test';
import { ApiClient } from '../helpers/apiClient';
import { DbClient } from '../helpers/dbClient';
import { env } from '../helpers/env';
import { TestHooks } from '../helpers/testHooks';
import { Trader } from '../helpers/trader';
import { WsClient } from '../helpers/wsClient';
import { seed } from '../test-data/seed';

type TestFixtures = {
  api: ApiClient;
  hooks: TestHooks;
  cleanState: void;
  openWs: () => Promise<WsClient>;
  loginAs: (username: string) => Promise<Trader>;
};

type WorkerFixtures = {
  appReady: void;
  db: DbClient;
};

export const test = base.extend<TestFixtures, WorkerFixtures>({
  api: async ({ request }, use) => {
    await use(new ApiClient(request));
  },

  hooks: async ({ request }, use) => {
    await use(new TestHooks(request));
  },

  // auto: runs around every test even if the test does not ask for it. Before: reset re-seeds
  // the database and resumes the feed, so no test depends on another. After: the database must
  // still agree with itself, so a bug that leaves bad data behind fails the test that caused it,
  // even when that test never looked at the broken rows.
  cleanState: [
    async ({ hooks, db }, use) => {
      await hooks.reset();
      await use();
      expect(await db.violations(seed), 'database invariants after this test').toEqual([]);
    },
    { auto: true },
  ],

  openWs: async ({}, use) => {
    const clients: WsClient[] = [];
    await use(async () => {
      const client = await WsClient.connect(env.wsUrl);
      clients.push(client);
      return client;
    });
    for (const client of clients) {
      client.close();
      expect(client.contractErrors, 'WebSocket messages that break the schema').toEqual([]);
    }
  },

  // Logs in through the API (UI login is only exercised by the auth UI tests).
  loginAs: async ({ api, request }, use) => {
    await use(async (username) => new Trader(request, username, await api.tokenFor(username)));
  },

  // Checked once per worker, so a stopped app fails with one clear message instead of
  // ECONNREFUSED in every test.
  appReady: [
    async ({}, use) => {
      const health = await fetch(`${env.appUrl}/health`).catch((err: Error) => err);
      if (health instanceof Error || !health.ok) {
        throw new Error(
          `app is not reachable at ${env.appUrl}. Start it with: docker compose up -d --build --wait`,
        );
      }
      // A normal run against an app with a bug switched on would just look like a broken suite.
      // Only the bug hunt (BUG_HUNT=1) runs tests against a deliberately broken app.
      const { bugs } = (await health.json()) as { bugs: string[] };
      if (bugs.length && process.env.BUG_HUNT !== '1') {
        throw new Error(
          `the app is running with bug toggles on: ${bugs.join(', ')}. Restart it with them off.`,
        );
      }
      const reset = await fetch(`${env.appUrl}/test/reset`, { method: 'POST' });
      if (reset.status === 404)
        throw new Error('test hooks are off. Start the app with TEST_HOOKS=true');
      await use();
    },
    { scope: 'worker', auto: true },
  ],

  // One pool per worker, closed when the worker finishes.
  db: [
    async ({}, use) => {
      const db = new DbClient(env.databaseUrl);
      await use(db);
      await db.close();
    },
    { scope: 'worker' },
  ],
});

export { expect };
