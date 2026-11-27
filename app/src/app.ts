import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import { activeBugs } from './bugs.js';
import { config } from './config.js';
import { pool } from './db/pool.js';
import { authRouter } from './routes/auth.js';
import { marketRouter } from './routes/market.js';
import { ordersRouter } from './routes/orders.js';
import { portfolioRouter } from './routes/portfolio.js';
import { testHooksRouter } from './routes/testHooks.js';
import { isFeedRunning } from './services/priceFeed.js';

export function createApp(): express.Express {
  const app = express();
  app.use(express.json());
  app.use(express.static(path.join(import.meta.dirname, '..', 'public')));
  app.get('/', (_req, res) => res.redirect('/market.html'));

  app.get('/health', async (_req, res) => {
    await pool.query('SELECT 1');
    res.json({ status: 'ok', feed: isFeedRunning() ? 'running' : 'paused', bugs: activeBugs() });
  });

  app.use(authRouter);
  app.use(marketRouter);
  app.use(ordersRouter);
  app.use(portfolioRouter);
  if (config.testHooks) app.use(testHooksRouter);

  app.use((req, res) => {
    res.status(404).json({ error: `not found: ${req.method} ${req.path}` });
  });

  // Express recognises an error handler by its four parameters, so next must stay.
  app.use((err: Error, req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof SyntaxError && 'body' in err) {
      res.status(400).json({ error: 'request body is not valid JSON' });
      return;
    }
    console.error(`${req.method} ${req.path} failed: ${err.stack ?? err.message}`);
    res.status(500).json({ error: 'internal error' });
  });

  return app;
}
