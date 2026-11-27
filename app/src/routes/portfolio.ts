import { Router } from 'express';
import { requireAuth } from '../auth/requireAuth.js';
import { getPortfolio } from '../services/portfolioService.js';

export const portfolioRouter = Router();

portfolioRouter.get('/portfolio', requireAuth, async (req, res) => {
  res.json(await getPortfolio(req.userId!));
});
