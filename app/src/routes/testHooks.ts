import { Router } from 'express';
import { seed } from '../db/seed.js';
import { pauseFeed, resumeFeed, runInPriceQueue, setPrice } from '../services/priceFeed.js';

// Mounted only when TEST_HOOKS=true (see app.ts), so these routes 404 otherwise.
export const testHooksRouter = Router();

// Reset also resumes the feed, so a test that paused it and then failed cannot leave the next
// test with a frozen market. The feed is restarted, so the first tick comes one full interval
// after reset and a test that pauses straight away sees exactly the seeded prices.
testHooksRouter.post('/test/reset', async (_req, res) => {
  await pauseFeed();
  await runInPriceQueue(seed);
  resumeFeed();
  console.log('test hook: database reset and re-seeded, feed running');
  res.json({ status: 'reset' });
});

testHooksRouter.post('/test/price', async (req, res) => {
  const { symbol, ltp } = req.body ?? {};
  if (typeof symbol !== 'string' || !Number.isInteger(ltp) || ltp <= 0) {
    res
      .status(400)
      .json({ error: 'symbol (string) and ltp (positive integer paise) are required' });
    return;
  }
  const result = await setPrice(symbol.toUpperCase(), ltp);
  if (!result.ok) {
    res.status(result.status).json({ error: result.error });
    return;
  }
  console.log(
    `test hook: ${result.tick.symbol} set to ${result.tick.ltp} (seq ${result.tick.seq})`,
  );
  res.json(result.tick);
});

testHooksRouter.post('/test/feed/pause', async (_req, res) => {
  await pauseFeed();
  console.log('test hook: price feed paused');
  res.json({ feed: 'paused' });
});

testHooksRouter.post('/test/feed/resume', (_req, res) => {
  resumeFeed();
  console.log('test hook: price feed resumed');
  res.json({ feed: 'running' });
});
