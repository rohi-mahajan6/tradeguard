import bcrypt from 'bcryptjs';
import type pg from 'pg';
import { pool, withTransaction } from './pool.js';

const seedPassword = process.env.SEED_PASSWORD;

const instruments = [
  { symbol: 'NOVX', name: 'Novex Industries', prevClosePaise: 125000 },
  { symbol: 'ZENT', name: 'Zentra Power', prevClosePaise: 48050 },
  { symbol: 'ORBL', name: 'Orbital Logistics', prevClosePaise: 236000 },
  { symbol: 'KAVI', name: 'Kavi Textiles', prevClosePaise: 9875 },
  { symbol: 'TRIQ', name: 'Triquetra Software', prevClosePaise: 61020 },
  { symbol: 'LUMA', name: 'Luma Pharma', prevClosePaise: 34515 },
  { symbol: 'VEXA', name: 'Vexa Motors', prevClosePaise: 152040 },
  { symbol: 'SOLR', name: 'Solar Ridge Energy', prevClosePaise: 7290 },
];

const users = [
  { username: 'trader1', availablePaise: 10_000_000 },
  { username: 'trader2', availablePaise: 10_000_000 },
  { username: 'lowfunds', availablePaise: 50_000 },
  { username: 'holder1', availablePaise: 5_000_000 },
];

const holdings = [
  { username: 'holder1', symbol: 'NOVX', qty: 10, avgPricePaise: 120000 },
  { username: 'holder1', symbol: 'ZENT', qty: 50, avgPricePaise: 45000 },
];

async function insertAll(client: pg.PoolClient): Promise<void> {
  await client.query(
    `TRUNCATE trades, order_events, orders, holdings, prices, instruments, funds, users
     RESTART IDENTITY CASCADE`,
  );

  for (const i of instruments) {
    await client.query(
      'INSERT INTO instruments (symbol, name, prev_close_paise) VALUES ($1, $2, $3)',
      [i.symbol, i.name, i.prevClosePaise],
    );
    await client.query('INSERT INTO prices (symbol, ltp_paise) VALUES ($1, $2)', [
      i.symbol,
      i.prevClosePaise,
    ]);
  }

  if (!seedPassword) throw new Error('missing required env var SEED_PASSWORD');
  // Hashed once: bcrypt is slow on purpose, and every seeded user shares the password.
  const passwordHash = await bcrypt.hash(seedPassword, 10);
  for (const u of users) {
    await client.query(
      `WITH new_user AS (
         INSERT INTO users (username, password_hash) VALUES ($1, $2) RETURNING id
       )
       INSERT INTO funds (user_id, available_paise) SELECT id, $3 FROM new_user`,
      [u.username, passwordHash, u.availablePaise],
    );
  }

  for (const h of holdings) {
    await client.query(
      `INSERT INTO holdings (user_id, symbol, qty, avg_price_paise)
       SELECT id, $2, $3, $4 FROM users WHERE username = $1`,
      [h.username, h.symbol, h.qty, h.avgPricePaise],
    );
  }
}

export async function seed(): Promise<void> {
  await withTransaction(insertAll);
}

if (import.meta.filename === process.argv[1]) {
  try {
    await seed();
    console.log(
      `seeded ${users.length} users, ${instruments.length} instruments, ${holdings.length} holdings`,
    );
  } finally {
    await pool.end();
  }
}
