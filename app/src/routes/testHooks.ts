import { Router } from 'express';
import { seed } from '../db/seed.js';

// Mounted only when TEST_HOOKS=true (see app.ts), so these routes 404 otherwise.
export const testHooksRouter = Router();

testHooksRouter.post('/test/reset', async (_req, res) => {
  await seed();
  console.log('test hook: database reset and re-seeded');
  res.json({ status: 'reset' });
});
