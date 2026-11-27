import pg from 'pg';
import { config } from '../config.js';

// Postgres returns BIGINT (type 20) as a string because it can exceed JS's safe integer range.
// Paise values in this app stay far below 2^53, so parsing to number is safe and simpler.
pg.types.setTypeParser(20, (value) => Number(value));

export const pool = new pg.Pool({ connectionString: config.databaseUrl });

export async function withTransaction<T>(fn: (client: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}
