import { test as base } from '@playwright/test';
import { ApiClient } from '../helpers/apiClient';
import { DbClient } from '../helpers/dbClient';
import { env } from '../helpers/env';
import { TestHooks } from '../helpers/testHooks';
import { Trader } from '../helpers/trader';
import { WsClient } from '../helpers/wsClient';

type TestFixtures = {
  api: ApiClient;
  hooks: TestHooks;
  cleanState: void;
  openWs: () => Promise<WsClient>;
  loginAs: (username: string) => Promise<Trader>;
};

type WorkerFixtures = {
  db: DbClient;
};

export const test = base.extend<TestFixtures, WorkerFixtures>({
  api: async ({ request }, use) => {
    await use(new ApiClient(request));
  },

  hooks: async ({ request }, use) => {
    await use(new TestHooks(request));
  },

  // auto: runs before every test even if the test does not ask for it.
  // Reset re-seeds the database and resumes the feed, so no test depends on another.
  cleanState: [
    async ({ hooks }, use) => {
      await hooks.reset();
      await use();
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
    for (const client of clients) client.close();
  },

  // Logs in through the API (UI login is only exercised by the auth UI tests).
  loginAs: async ({ api, request }, use) => {
    await use(async (username) => new Trader(request, username, await api.tokenFor(username)));
  },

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

export { expect } from '@playwright/test';
