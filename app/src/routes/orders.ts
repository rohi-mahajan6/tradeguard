import { Router } from 'express';
import { requireAuth } from '../auth/requireAuth.js';
import { pool } from '../db/pool.js';
import { checkPrices, parseOrder } from '../market/orderRules.js';
import { cancelOrder, getOrder, listOrders, placeOrder } from '../services/orderService.js';

export const ordersRouter = Router();
ordersRouter.use('/orders', requireAuth);

function parseId(raw: string): number | undefined {
  const id = Number(raw);
  return Number.isInteger(id) && id > 0 ? id : undefined;
}

ordersRouter.post('/orders', async (req, res) => {
  const parsed = parseOrder(req.body);
  if (!parsed.ok) {
    res.status(400).json({ error: parsed.error });
    return;
  }
  const { input } = parsed;

  const { rows } = await pool.query<{ tick_size_paise: number; prev_close_paise: number }>(
    'SELECT tick_size_paise, prev_close_paise FROM instruments WHERE symbol = $1',
    [input.symbol],
  );
  const instrument = rows[0];
  if (!instrument) {
    res.status(400).json({ error: `unknown symbol ${input.symbol}` });
    return;
  }
  const priceError = checkPrices(input, {
    tickSizePaise: instrument.tick_size_paise,
    prevClosePaise: instrument.prev_close_paise,
  });
  if (priceError) {
    res.status(400).json({ error: priceError });
    return;
  }

  const result = await placeOrder(req.userId!, input);
  if (!result.ok) {
    res.status(422).json({ error: result.error, order: result.order });
    return;
  }
  res.status(201).json(result.order);
});

ordersRouter.get('/orders', async (req, res) => {
  res.json(await listOrders(req.userId!));
});

ordersRouter.get('/orders/:id', async (req, res) => {
  const id = parseId(req.params.id);
  const order = id && (await getOrder(req.userId!, id));
  if (!order) {
    res.status(404).json({ error: `order ${req.params.id} not found` });
    return;
  }
  res.json(order);
});

ordersRouter.post('/orders/:id/cancel', async (req, res) => {
  const id = parseId(req.params.id);
  if (!id) {
    res.status(404).json({ error: `order ${req.params.id} not found` });
    return;
  }
  const result = await cancelOrder(req.userId!, id);
  if (!result.ok) {
    res.status(result.status).json({ error: result.error });
    return;
  }
  res.json(result.order);
});
