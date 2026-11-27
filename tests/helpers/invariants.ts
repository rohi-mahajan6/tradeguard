import type pg from 'pg';

// Rules the database must satisfy after any sequence of API calls. Each query returns one row per
// violation with a readable message, so a failure says exactly what is wrong and where.

export type Seed = {
  funds: Record<string, number>;
  holdings: { username: string; symbol: string; qty: number }[];
};

const LIVE = `('OPEN', 'TRIGGER_PENDING')`;

const ALLOWED_TRANSITIONS = `(VALUES
  (NULL, 'OPEN'), (NULL, 'TRIGGER_PENDING'), (NULL, 'REJECTED'),
  ('OPEN', 'EXECUTED'), ('OPEN', 'CANCELLED'),
  ('TRIGGER_PENDING', 'OPEN'), ('TRIGGER_PENDING', 'CANCELLED')
) AS allowed (from_status, to_status)`;

// `seed` names which part of the seed a check receives as $1.
const checks: { name: string; sql: string; seed?: keyof Seed }[] = [
  {
    name: 'user blocked funds equal the sum of their live order blocks',
    sql: `SELECT 'user ' || u.username || ': funds.blocked ' || f.blocked_paise
                 || ' but live orders block ' || COALESCE(SUM(o.blocked_paise), 0) AS problem
          FROM funds f JOIN users u ON u.id = f.user_id
          LEFT JOIN orders o ON o.user_id = f.user_id AND o.status IN ${LIVE}
          GROUP BY u.username, f.blocked_paise
          HAVING f.blocked_paise <> COALESCE(SUM(o.blocked_paise), 0)`,
  },
  {
    name: 'live BUY orders block qty x price, everything else blocks nothing',
    sql: `SELECT 'order ' || id || ' (' || side || ' ' || status || ') blocks ' || blocked_paise
                 || ', expected ' || CASE WHEN status IN ${LIVE} AND side = 'BUY'
                                          THEN qty * price_paise ELSE 0 END AS problem
          FROM orders
          WHERE blocked_paise <> CASE WHEN status IN ${LIVE} AND side = 'BUY'
                                      THEN qty * price_paise ELSE 0 END`,
  },
  {
    name: 'every status change is an allowed transition',
    sql: `SELECT 'order ' || e.order_id || ': ' || COALESCE(e.from_status, 'NULL') || ' -> '
                 || e.to_status || ' is not an allowed transition' AS problem
          FROM order_events e
          WHERE NOT EXISTS (
            SELECT 1 FROM ${ALLOWED_TRANSITIONS}
            WHERE allowed.from_status IS NOT DISTINCT FROM e.from_status
              AND allowed.to_status = e.to_status)`,
  },
  {
    name: 'each event starts where the previous one ended',
    sql: `SELECT 'order ' || order_id || ': event goes ' || COALESCE(from_status, 'NULL')
                 || ' -> ' || to_status || ' after ' || COALESCE(prev_to, 'nothing') AS problem
          FROM (SELECT order_id, from_status, to_status,
                       LAG(to_status) OVER (PARTITION BY order_id ORDER BY id) AS prev_to
                FROM order_events) e
          WHERE from_status IS DISTINCT FROM prev_to`,
  },
  {
    name: 'the last event matches the order status',
    sql: `SELECT 'order ' || o.id || ' is ' || o.status || ' but its last event is '
                 || COALESCE(last.to_status, 'missing') AS problem
          FROM orders o
          LEFT JOIN LATERAL (SELECT to_status FROM order_events
                             WHERE order_id = o.id ORDER BY id DESC LIMIT 1) last ON true
          WHERE last.to_status IS DISTINCT FROM o.status`,
  },
  {
    name: 'EXECUTED orders have exactly one trade and no other order has any',
    sql: `SELECT 'order ' || o.id || ' is ' || o.status || ' with ' || count(t.id) || ' trades'
                 AS problem
          FROM orders o LEFT JOIN trades t ON t.order_id = o.id
          GROUP BY o.id, o.status
          HAVING count(t.id) <> CASE WHEN o.status = 'EXECUTED' THEN 1 ELSE 0 END`,
  },
  {
    name: 'trades match their order qty, and LIMIT and SL fill at the limit price',
    sql: `SELECT 'trade for order ' || o.id || ': ' || t.qty || ' @ ' || t.price_paise
                 || ' vs order ' || o.qty || ' @ ' || COALESCE(o.price_paise::text, 'market')
                 AS problem
          FROM trades t JOIN orders o ON o.id = t.order_id
          WHERE t.qty <> o.qty OR (o.type <> 'MARKET' AND t.price_paise <> o.price_paise)`,
  },
  {
    name: 'available + blocked equals the seeded funds plus sells minus buys',
    sql: `SELECT 'user ' || u.username || ': available + blocked is '
                 || (f.available_paise + f.blocked_paise) || ', trades say '
                 || (seed.value::bigint + COALESCE(net.paise, 0)) AS problem
          FROM funds f JOIN users u ON u.id = f.user_id
          JOIN json_each_text($1::json) seed ON seed.key = u.username
          LEFT JOIN LATERAL (
            SELECT SUM(CASE WHEN o.side = 'SELL' THEN t.qty * t.price_paise
                            ELSE -t.qty * t.price_paise END) AS paise
            FROM trades t JOIN orders o ON o.id = t.order_id WHERE o.user_id = u.id) net ON true
          WHERE f.available_paise + f.blocked_paise <> seed.value::bigint + COALESCE(net.paise, 0)`,
    seed: 'funds',
  },
  {
    name: 'holdings equal the seeded qty plus buys minus sells',
    sql: `WITH seed AS (
            SELECT s->>'username' AS username, s->>'symbol' AS symbol, (s->>'qty')::int AS qty
            FROM json_array_elements($1::json) s),
          traded AS (
            SELECT u.username, o.symbol,
                   SUM(CASE WHEN o.side = 'BUY' THEN t.qty ELSE -t.qty END) AS qty
            FROM trades t JOIN orders o ON o.id = t.order_id JOIN users u ON u.id = o.user_id
            GROUP BY u.username, o.symbol),
          held AS (
            SELECT u.username, h.symbol, h.qty
            FROM holdings h JOIN users u ON u.id = h.user_id)
          SELECT 'user ' || k.username || ' ' || k.symbol || ': holds ' || COALESCE(held.qty, 0)
                 || ', seed + trades say ' || (COALESCE(seed.qty, 0) + COALESCE(traded.qty, 0))
                 AS problem
          FROM (SELECT username, symbol FROM seed UNION SELECT username, symbol FROM traded
                UNION SELECT username, symbol FROM held) k
          LEFT JOIN seed USING (username, symbol)
          LEFT JOIN traded USING (username, symbol)
          LEFT JOIN held USING (username, symbol)
          WHERE COALESCE(held.qty, 0) <> COALESCE(seed.qty, 0) + COALESCE(traded.qty, 0)`,
    seed: 'holdings',
  },
];

// All checks read one snapshot (REPEATABLE READ), so a price tick committing between two
// queries cannot make consistent data look broken.
export async function findViolations(pool: pg.Pool, seed: Seed): Promise<string[]> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const problems: string[] = [];
    for (const check of checks) {
      const params = check.seed ? [JSON.stringify(seed[check.seed])] : [];
      const { rows } = await client.query<{ problem: string }>(check.sql, params);
      problems.push(...rows.map((r) => `${check.name}: ${r.problem}`));
    }
    await client.query('COMMIT');
    return problems;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}
