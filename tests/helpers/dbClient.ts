import pg from 'pg';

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

  close(): Promise<void> {
    return this.pool.end();
  }
}
