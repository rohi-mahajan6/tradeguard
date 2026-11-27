import { env } from './helpers/env';

// Fail once with a clear message instead of every test failing with ECONNREFUSED.
export default async function globalSetup(): Promise<void> {
  try {
    const res = await fetch(`${env.appUrl}/health`);
    if (!res.ok) throw new Error(`health returned ${res.status}`);
  } catch (err) {
    throw new Error(
      `app is not reachable at ${env.appUrl} (${(err as Error).message}). ` +
        'Start it with: docker compose up -d --build --wait',
    );
  }

  const reset = await fetch(`${env.appUrl}/test/reset`, { method: 'POST' });
  if (reset.status === 404) {
    throw new Error('test hooks are off. Start the app with TEST_HOOKS=true');
  }
}
