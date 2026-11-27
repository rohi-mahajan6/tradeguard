import pg from 'pg';
import { findViolations, type Seed } from './invariants';

// Same reason as the app: BIGINT paise values fit safely in a JS number.
pg.types.setTypeParser(20, (value) => Number(value));

export type LoginState = { failedLogins: number; locked: boolean };

export class DbClient {
  private readonly pool: pg.Pool;

  constructor(connectionString: string) {
    this.pool = new pg.Pool({ connectionString, max: 2 });
  }

  async loginState(username: string): Promise<LoginState> {
    const { rows } = await this.pool.query<{ failed_logins: number; locked: boolean }>(
      'SELECT failed_logins, locked_at IS NOT NULL AS locked FROM users WHERE username = $1',
      [username],
    );
    const row = rows[0];
    if (!row) throw new Error(`user ${username} not found in db`);
    return { failedLogins: row.failed_logins, locked: row.locked };
  }

  async allLoginStates(): Promise<Record<string, LoginState>> {
    const { rows } = await this.pool.query<{
      username: string;
      failed_logins: number;
      locked: boolean;
    }>('SELECT username, failed_logins, locked_at IS NOT NULL AS locked FROM users');
    return Object.fromEntries(
      rows.map((r) => [r.username, { failedLogins: r.failed_logins, locked: r.locked }]),
    );
  }

  async price(symbol: string): Promise<{ ltp: number; seq: number }> {
    const { rows } = await this.pool.query<{ ltp_paise: number; seq: number }>(
      'SELECT ltp_paise, seq FROM prices WHERE symbol = $1',
      [symbol],
    );
    const row = rows[0];
    if (!row) throw new Error(`no price row for ${symbol}`);
    return { ltp: row.ltp_paise, seq: row.seq };
  }

  async funds(username: string): Promise<{ available: number; blocked: number }> {
    const { rows } = await this.pool.query<{ available_paise: number; blocked_paise: number }>(
      `SELECT f.available_paise, f.blocked_paise
       FROM funds f JOIN users u ON u.id = f.user_id WHERE u.username = $1`,
      [username],
    );
    const row = rows[0];
    if (!row) throw new Error(`no funds row for ${username}`);
    return { available: row.available_paise, blocked: row.blocked_paise };
  }

  async holding(
    username: string,
    symbol: string,
  ): Promise<{ qty: number; avgPrice: number; realizedPnl: number } | undefined> {
    const { rows } = await this.pool.query<{
      qty: number;
      avg_price_paise: number;
      realized_pnl_paise: number;
    }>(
      `SELECT h.qty, h.avg_price_paise, h.realized_pnl_paise
       FROM holdings h JOIN users u ON u.id = h.user_id
       WHERE u.username = $1 AND h.symbol = $2`,
      [username, symbol],
    );
    const row = rows[0];
    return (
      row && { qty: row.qty, avgPrice: row.avg_price_paise, realizedPnl: row.realized_pnl_paise }
    );
  }

  async orderStatus(orderId: number): Promise<{ status: string; blocked: number }> {
    const { rows } = await this.pool.query<{ status: string; blocked_paise: number }>(
      'SELECT status, blocked_paise FROM orders WHERE id = $1',
      [orderId],
    );
    const row = rows[0];
    if (!row) throw new Error(`order ${orderId} not found in db`);
    return { status: row.status, blocked: row.blocked_paise };
  }

  // Status transitions in the order they happened, e.g. ['-> OPEN', 'OPEN -> EXECUTED'].
  async orderEvents(orderId: number): Promise<string[]> {
    const { rows } = await this.pool.query<{ from_status: string | null; to_status: string }>(
      'SELECT from_status, to_status FROM order_events WHERE order_id = $1 ORDER BY id',
      [orderId],
    );
    return rows.map((r) => `${r.from_status ?? ''} -> ${r.to_status}`.trim());
  }

  async trades(orderId: number): Promise<{ qty: number; price: number }[]> {
    const { rows } = await this.pool.query<{ qty: number; price_paise: number }>(
      'SELECT qty, price_paise FROM trades WHERE order_id = $1',
      [orderId],
    );
    return rows.map((r) => ({ qty: r.qty, price: r.price_paise }));
  }

  async orderCount(): Promise<number> {
    const { rows } = await this.pool.query<{ count: number }>('SELECT count(*) FROM orders');
    return Number(rows[0]!.count);
  }

  // Money check from first principles: starting balance minus what executed buys cost plus
  // what executed sells earned must equal available + blocked. Any lost or doubled update
  // breaks this.
  async fundsLedger(
    username: string,
    startingPaise: number,
  ): Promise<{ expected: number; actual: number }> {
    const { rows } = await this.pool.query<{ net: number }>(
      `SELECT COALESCE(SUM(CASE WHEN o.side = 'SELL' THEN t.qty * t.price_paise
                                ELSE -t.qty * t.price_paise END), 0) AS net
       FROM trades t JOIN orders o ON o.id = t.order_id JOIN users u ON u.id = o.user_id
       WHERE u.username = $1`,
      [username],
    );
    const funds = await this.funds(username);
    return {
      expected: startingPaise + Number(rows[0]!.net),
      actual: funds.available + funds.blocked,
    };
  }

  violations(seed: Seed): Promise<string[]> {
    return findViolations(this.pool, seed);
  }

  // Raw SQL for tests that deliberately corrupt data to prove a check catches it.
  async execute(sql: string, params: unknown[] = []): Promise<void> {
    await this.pool.query(sql, params);
  }

  close(): Promise<void> {
    return this.pool.end();
  }
}
