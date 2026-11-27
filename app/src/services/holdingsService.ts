import type pg from 'pg';
import { newAveragePrice } from '../market/orderRules.js';

type Holding = { qty: number; avgPrice: number };

async function lockHolding(
  client: pg.PoolClient,
  userId: number,
  symbol: string,
): Promise<Holding | undefined> {
  const { rows } = await client.query<{ qty: number; avg_price_paise: number }>(
    'SELECT qty, avg_price_paise FROM holdings WHERE user_id = $1 AND symbol = $2 FOR UPDATE',
    [userId, symbol],
  );
  const row = rows[0];
  return row && { qty: row.qty, avgPrice: row.avg_price_paise };
}

// Held qty minus qty already promised to live SELL orders, so two SELL orders cannot both
// sell the same shares.
export async function sellableQty(
  client: pg.PoolClient,
  userId: number,
  symbol: string,
): Promise<number> {
  const { rows } = await client.query<{ sellable: number }>(
    `SELECT COALESCE((SELECT qty FROM holdings WHERE user_id = $1 AND symbol = $2), 0)
          - COALESCE((SELECT SUM(qty) FROM orders
                      WHERE user_id = $1 AND symbol = $2 AND side = 'SELL'
                        AND status IN ('OPEN', 'TRIGGER_PENDING')), 0) AS sellable`,
    [userId, symbol],
  );
  return Number(rows[0]!.sellable);
}

export async function addToHolding(
  client: pg.PoolClient,
  userId: number,
  symbol: string,
  qty: number,
  price: number,
): Promise<void> {
  const held = await lockHolding(client, userId, symbol);
  if (!held) {
    await client.query(
      'INSERT INTO holdings (user_id, symbol, qty, avg_price_paise) VALUES ($1, $2, $3, $4)',
      [userId, symbol, qty, price],
    );
    return;
  }
  const avg = newAveragePrice(held.qty, held.avgPrice, qty, price);
  await client.query(
    'UPDATE holdings SET qty = qty + $3, avg_price_paise = $4 WHERE user_id = $1 AND symbol = $2',
    [userId, symbol, qty, avg],
  );
}

// Average price does not change on a sell; the gain or loss against it is realized.
export async function removeFromHolding(
  client: pg.PoolClient,
  userId: number,
  symbol: string,
  qty: number,
  price: number,
): Promise<void> {
  const held = await lockHolding(client, userId, symbol);
  if (!held || held.qty < qty) {
    throw new Error(`user ${userId} holds ${held?.qty ?? 0} ${symbol}, cannot remove ${qty}`);
  }
  await client.query(
    `UPDATE holdings
     SET qty = qty - $3, realized_pnl_paise = realized_pnl_paise + $4
     WHERE user_id = $1 AND symbol = $2`,
    [userId, symbol, qty, (price - held.avgPrice) * qty],
  );
}
