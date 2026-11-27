import type pg from 'pg';
import { bugs } from '../bugs.js';
import { pool, withTransaction } from '../db/pool.js';
import {
  matchAction,
  type OrderInput,
  type OrderStatus,
  type OrderType,
  type Side,
} from '../market/orderRules.js';
import { blockFunds, creditSale, lockFunds, releaseFunds, settleBuy } from './fundsService.js';
import { addToHolding, removeFromHolding, sellableQty } from './holdingsService.js';

type OrderRow = {
  id: number;
  user_id: number;
  symbol: string;
  side: Side;
  type: OrderType;
  qty: number;
  price_paise: number | null;
  trigger_price_paise: number | null;
  status: OrderStatus;
  reject_reason: string | null;
  blocked_paise: number;
  fill_price_paise: number | null;
  created_at: Date;
  updated_at: Date;
};

export type Order = ReturnType<typeof toOrder>;

export type PlaceResult = { ok: true; order: Order } | { ok: false; error: string; order: Order };

export type CancelResult =
  { ok: true; order: Order } | { ok: false; status: 404 | 409; error: string };

type Db = pg.PoolClient | pg.Pool;

function toOrder(row: OrderRow) {
  return {
    id: row.id,
    symbol: row.symbol,
    side: row.side,
    type: row.type,
    qty: row.qty,
    price: row.price_paise,
    triggerPrice: row.trigger_price_paise,
    status: row.status,
    rejectReason: row.reject_reason,
    blocked: row.blocked_paise,
    fillPrice: row.fill_price_paise,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

const SELECT_ORDER = `
  SELECT o.id, o.user_id, o.symbol, o.side, o.type, o.qty, o.price_paise, o.trigger_price_paise,
         o.status, o.reject_reason, o.blocked_paise, t.price_paise AS fill_price_paise,
         o.created_at, o.updated_at
  FROM orders o LEFT JOIN trades t ON t.order_id = o.id`;

async function readOrder(db: Db, id: number, lock = false): Promise<OrderRow | undefined> {
  const { rows } = await db.query<OrderRow>(
    `${SELECT_ORDER} WHERE o.id = $1 ${lock ? 'FOR UPDATE OF o' : ''}`,
    [id],
  );
  return rows[0];
}

async function readLtp(db: Db, symbol: string): Promise<number> {
  const { rows } = await db.query<{ ltp_paise: number }>(
    'SELECT ltp_paise FROM prices WHERE symbol = $1',
    [symbol],
  );
  return rows[0]!.ltp_paise;
}

async function addEvent(
  client: pg.PoolClient,
  orderId: number,
  from: OrderStatus | null,
  to: OrderStatus,
): Promise<void> {
  await client.query(
    'INSERT INTO order_events (order_id, from_status, to_status) VALUES ($1, $2, $3)',
    [orderId, from, to],
  );
}

async function setStatus(
  client: pg.PoolClient,
  order: OrderRow,
  to: OrderStatus,
  blocked = order.blocked_paise,
): Promise<void> {
  await client.query(
    'UPDATE orders SET status = $2, blocked_paise = $3, updated_at = now() WHERE id = $1',
    [order.id, to, blocked],
  );
  await addEvent(client, order.id, order.status, to);
  order.status = to;
  order.blocked_paise = blocked;
}

async function insertOrder(
  client: pg.PoolClient,
  userId: number,
  input: OrderInput,
  status: OrderStatus,
  blocked: number,
  rejectReason: string | null = null,
): Promise<OrderRow> {
  const { rows } = await client.query<{ id: number }>(
    `INSERT INTO orders (user_id, symbol, side, type, qty, price_paise, trigger_price_paise,
                         status, reject_reason, blocked_paise)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id`,
    [
      userId,
      input.symbol,
      input.side,
      input.type,
      input.qty,
      input.price,
      input.triggerPrice,
      status,
      rejectReason,
      blocked,
    ],
  );
  const id = rows[0]!.id;
  await addEvent(client, id, null, status);
  return (await readOrder(client, id))!;
}

// The caller holds the user's funds lock and the order row lock.
async function execute(client: pg.PoolClient, order: OrderRow, fillPrice: number): Promise<void> {
  const value = order.qty * fillPrice;
  if (order.side === 'BUY') {
    await settleBuy(client, order.user_id, order.blocked_paise, value);
    await addToHolding(client, order.user_id, order.symbol, order.qty, fillPrice);
  } else {
    await removeFromHolding(client, order.user_id, order.symbol, order.qty, fillPrice);
    await creditSale(client, order.user_id, value);
  }
  await client.query('INSERT INTO trades (order_id, qty, price_paise) VALUES ($1, $2, $3)', [
    order.id,
    order.qty,
    fillPrice,
  ]);
  await setStatus(client, order, 'EXECUTED', 0);
  console.log(
    `order ${order.id} executed: ${order.side} ${order.qty} ${order.symbol} @ ${fillPrice}`,
  );
}

// Checks the order against the business rules that need the database. Returns a reject
// reason, or undefined when the order can go ahead.
async function rejectReason(
  client: pg.PoolClient,
  userId: number,
  input: OrderInput,
  available: number,
  cost: number,
): Promise<string | undefined> {
  if (input.side === 'BUY') {
    if (cost > available) return `insufficient funds: need ${cost}, available ${available}`;
    return undefined;
  }
  const sellable = await sellableQty(client, userId, input.symbol);
  if (input.qty > sellable) {
    return `insufficient holdings: selling ${input.qty} ${input.symbol}, sellable ${sellable}`;
  }
  return undefined;
}

export async function placeOrder(userId: number, input: OrderInput): Promise<PlaceResult> {
  const placed = await withTransaction(async (client): Promise<PlaceResult> => {
    const funds = await lockFunds(client, userId);
    const marketPrice = input.type === 'MARKET' ? await readLtp(client, input.symbol) : null;
    const cost = input.qty * (marketPrice ?? input.price!);

    const reason = await rejectReason(client, userId, input, funds.available, cost);
    if (reason) {
      const order = await insertOrder(client, userId, input, 'REJECTED', 0, reason);
      console.log(`order ${order.id} rejected: ${reason}`);
      return { ok: false, error: reason, order: toOrder(order) };
    }

    if (marketPrice !== null) {
      const order = await insertOrder(client, userId, input, 'OPEN', 0);
      await execute(client, order, marketPrice);
      return { ok: true, order: toOrder((await readOrder(client, order.id))!) };
    }

    // Only BUY orders block money; a SELL is covered by the holding.
    const blocked = input.side === 'BUY' ? cost : 0;
    if (blocked > 0) await blockFunds(client, userId, blocked);
    const status = input.type === 'SL' ? 'TRIGGER_PENDING' : 'OPEN';
    const order = await insertOrder(client, userId, input, status, blocked);
    return { ok: true, order: toOrder(order) };
  });

  if (!placed.ok || placed.order.status === 'EXECUTED') return placed;

  // A LIMIT or SL order may already be matched by the current price, so check it now
  // instead of waiting for the next tick.
  await matchOrder(placed.order.id, await readLtp(pool, input.symbol));
  return { ok: true, order: toOrder((await readOrder(pool, placed.order.id))!) };
}

// Applies one price to one live order. Safe to call for an order that has already moved on:
// it re-reads the status under the lock and does nothing if the order is no longer live.
export async function matchOrder(orderId: number, ltp: number): Promise<void> {
  await withTransaction(async (client) => {
    const { rows } = await client.query<{ user_id: number }>(
      'SELECT user_id FROM orders WHERE id = $1',
      [orderId],
    );
    if (!rows[0]) return;
    // Same lock order as placeOrder and cancelOrder (funds, then order), so they cannot deadlock.
    await lockFunds(client, rows[0].user_id);
    const order = await readOrder(client, orderId, true);
    if (!order || (order.status !== 'OPEN' && order.status !== 'TRIGGER_PENDING')) return;

    const action = matchAction(
      {
        side: order.side,
        status: order.status,
        price: order.price_paise!,
        triggerPrice: order.trigger_price_paise,
      },
      ltp,
    );
    if (action.trigger) {
      await setStatus(client, order, 'OPEN');
      console.log(`order ${order.id} triggered at ${ltp}`);
    }
    if (action.execute) await execute(client, order, order.price_paise!);
  });
}

export async function cancelOrder(userId: number, orderId: number): Promise<CancelResult> {
  return withTransaction(async (client): Promise<CancelResult> => {
    await lockFunds(client, userId);
    const order = await readOrder(client, orderId, true);
    if (!order || order.user_id !== userId) {
      return { ok: false, status: 404, error: `order ${orderId} not found` };
    }
    if (order.status !== 'OPEN' && order.status !== 'TRIGGER_PENDING') {
      return {
        ok: false,
        status: 409,
        error: `order ${orderId} is ${order.status} and cannot be cancelled`,
      };
    }
    const released = order.blocked_paise;
    // BUG_CANCEL_NO_RELEASE: the order is cancelled but its money stays blocked.
    if (released > 0 && !bugs.cancelNoRelease) await releaseFunds(client, userId, released);
    await setStatus(client, order, 'CANCELLED', 0);
    console.log(`order ${orderId} cancelled, released ${released}`);
    return { ok: true, order: toOrder((await readOrder(client, orderId))!) };
  });
}

export async function getOrder(userId: number, orderId: number): Promise<Order | undefined> {
  const row = await readOrder(pool, orderId);
  return row && row.user_id === userId ? toOrder(row) : undefined;
}

export async function listOrders(userId: number): Promise<Order[]> {
  const { rows } = await pool.query<OrderRow>(
    `${SELECT_ORDER} WHERE o.user_id = $1 ORDER BY o.id DESC LIMIT 100`,
    [userId],
  );
  return rows.map(toOrder);
}

export async function liveOrderIds(symbol: string): Promise<number[]> {
  const { rows } = await pool.query<{ id: number }>(
    `SELECT id FROM orders WHERE symbol = $1 AND status IN ('OPEN', 'TRIGGER_PENDING')
     ORDER BY id`,
    [symbol],
  );
  return rows.map((r) => r.id);
}
