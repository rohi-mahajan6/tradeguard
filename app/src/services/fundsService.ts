import type pg from 'pg';
import { bugs } from '../bugs.js';

// Every function here runs inside the caller's transaction. The caller must have called
// lockFunds first, so no other transaction can change this user's balance in between.

export type Funds = { available: number; blocked: number };

export async function lockFunds(client: pg.PoolClient, userId: number): Promise<Funds> {
  // BUG_NO_ROW_LOCK: without FOR UPDATE, parallel requests read the same balance and both spend it.
  const lock = bugs.noRowLock ? '' : 'FOR UPDATE';
  const { rows } = await client.query<{ available_paise: number; blocked_paise: number }>(
    `SELECT available_paise, blocked_paise FROM funds WHERE user_id = $1 ${lock}`,
    [userId],
  );
  const row = rows[0];
  if (!row) throw new Error(`no funds row for user ${userId}`);
  return { available: row.available_paise, blocked: row.blocked_paise };
}

async function changeFunds(
  client: pg.PoolClient,
  userId: number,
  availableDelta: number,
  blockedDelta: number,
): Promise<void> {
  await client.query(
    `UPDATE funds
     SET available_paise = available_paise + $2, blocked_paise = blocked_paise + $3,
         updated_at = now()
     WHERE user_id = $1`,
    [userId, availableDelta, blockedDelta],
  );
}

export function blockFunds(client: pg.PoolClient, userId: number, amount: number) {
  return changeFunds(client, userId, -amount, amount);
}

export function releaseFunds(client: pg.PoolClient, userId: number, amount: number) {
  return changeFunds(client, userId, amount, -amount);
}

// Turns an order's block into the real debit. For a LIMIT fill the cost equals the block, so
// available does not move; for a MARKET buy nothing was blocked and the cost comes from available.
export function settleBuy(client: pg.PoolClient, userId: number, blocked: number, cost: number) {
  const debit = bugs.doubleDebit ? cost * 2 : cost; // BUG_DOUBLE_DEBIT
  return changeFunds(client, userId, blocked - debit, -blocked);
}

export function creditSale(client: pg.PoolClient, userId: number, proceeds: number) {
  return changeFunds(client, userId, proceeds, 0);
}
