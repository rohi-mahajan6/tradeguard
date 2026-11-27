import type pg from 'pg';
import { bugs, STALE_SYMBOL } from '../bugs.js';
import { pool, withTransaction } from '../db/pool.js';
import { circuitLimits, isOnTick, isWithinCircuit, nextPrice } from '../market/priceRules.js';

const TICK_INTERVAL_MS = 1000;

export type Tick = { symbol: string; ltp: number; seq: number; ts: string };

export type SetPriceResult =
  { ok: true; tick: Tick } | { ok: false; status: 400 | 404; error: string };

type PriceRow = {
  symbol: string;
  ltp_paise: number;
  seq: number;
  updated_at: Date;
};

type TickListener = (tick: Tick) => void | Promise<void>;
const listeners: TickListener[] = [];
let timer: NodeJS.Timeout | undefined;
let running = false;

// Every price write and its broadcast run through this chain, one at a time. That keeps the
// broadcast order the same as the commit order, so clients never see a symbol's seq go backwards.
let writeChain: Promise<unknown> = Promise.resolve();
function enqueue<T>(write: () => Promise<T>): Promise<T> {
  const result = writeChain.then(write);
  writeChain = result.catch(() => undefined);
  return result;
}

function toTick(row: PriceRow): Tick {
  return {
    symbol: row.symbol,
    ltp: row.ltp_paise,
    seq: row.seq,
    ts: row.updated_at.toISOString(),
  };
}

// Awaited inside the write queue, so by the time a price write finishes, every listener
// (including order matching) has handled it. A test that sets a price can check orders straight away.
async function publish(ticks: Tick[]): Promise<void> {
  for (const tick of ticks) for (const listener of listeners) await listener(tick);
}

async function savePrice(client: pg.PoolClient, symbol: string, ltpPaise: number): Promise<Tick> {
  const { rows } = await client.query<PriceRow>(
    `UPDATE prices SET ltp_paise = $2, seq = seq + 1, updated_at = now()
     WHERE symbol = $1
     RETURNING symbol, ltp_paise, seq, updated_at`,
    [symbol, ltpPaise],
  );
  return toTick(rows[0]!);
}

async function moveAllPrices(): Promise<Tick[]> {
  return withTransaction(async (client) => {
    const { rows } = await client.query<{
      symbol: string;
      ltp_paise: number;
      tick_size_paise: number;
      prev_close_paise: number;
    }>(
      `SELECT p.symbol, p.ltp_paise, i.tick_size_paise, i.prev_close_paise
       FROM prices p JOIN instruments i USING (symbol)
       ORDER BY p.symbol`,
    );
    const ticks: Tick[] = [];
    for (const row of rows) {
      if (bugs.stalePrice && row.symbol === STALE_SYMBOL) continue; // BUG_STALE_PRICE
      const limits = circuitLimits(row.prev_close_paise, row.tick_size_paise);
      const next = nextPrice(row.ltp_paise, row.tick_size_paise, limits);
      ticks.push(await savePrice(client, row.symbol, next));
    }
    return ticks;
  });
}

// BUG_OUT_OF_ORDER_TICKS: every 3rd feed tick of a symbol goes out with a seq 2 lower than the
// one saved. The database stays right; only what clients receive is wrong.
const feedTicksSent = new Map<string, number>();
function withBrokenSeq(tick: Tick): Tick {
  const count = (feedTicksSent.get(tick.symbol) ?? 0) + 1;
  feedTicksSent.set(tick.symbol, count);
  return count % 3 === 0 ? { ...tick, seq: tick.seq - 2 } : tick;
}

// A new tick is scheduled only after the previous one finishes, so a slow DB cannot stack ticks.
function scheduleTick(): void {
  timer = setTimeout(runTick, TICK_INTERVAL_MS);
}

async function runTick(): Promise<void> {
  timer = undefined;
  try {
    await enqueue(async () => {
      // The feed may have been paused while this tick waited in the queue.
      if (!running) return;
      const ticks = await moveAllPrices();
      await publish(bugs.outOfOrderTicks ? ticks.map(withBrokenSeq) : ticks);
    });
  } catch (err) {
    console.error(`price feed tick failed: ${(err as Error).message}`);
  }
  // resumeFeed may already have scheduled the next tick while this one ran.
  if (running && !timer) scheduleTick();
}

export function onTick(listener: TickListener): void {
  listeners.push(listener);
}

export function resumeFeed(): void {
  if (running) return;
  running = true;
  scheduleTick();
}

// Resolves only after any tick already in the queue has finished or been skipped,
// so callers can rely on no feed tick arriving after this returns.
export async function pauseFeed(): Promise<void> {
  running = false;
  clearTimeout(timer);
  timer = undefined;
  await enqueue(async () => undefined);
}

// Runs a write (such as the test reset) in the same queue as price writes,
// so it cannot interleave with a tick or a snapshot.
export function runInPriceQueue<T>(write: () => Promise<T>): Promise<T> {
  return enqueue(write);
}

export function isFeedRunning(): boolean {
  return running;
}

export async function setPrice(symbol: string, ltpPaise: number): Promise<SetPriceResult> {
  return enqueue(async () => {
    const result = await withTransaction(async (client): Promise<SetPriceResult> => {
      const { rows } = await client.query<{ tick_size_paise: number; prev_close_paise: number }>(
        'SELECT tick_size_paise, prev_close_paise FROM instruments WHERE symbol = $1',
        [symbol],
      );
      const instrument = rows[0];
      if (!instrument) return { ok: false, status: 404, error: `unknown symbol ${symbol}` };

      const tickSize = instrument.tick_size_paise;
      const limits = circuitLimits(instrument.prev_close_paise, tickSize);
      if (!isOnTick(ltpPaise, tickSize)) {
        return {
          ok: false,
          status: 400,
          error: `ltp ${ltpPaise} is not a multiple of tick size ${tickSize}`,
        };
      }
      if (!isWithinCircuit(ltpPaise, limits)) {
        return {
          ok: false,
          status: 400,
          error: `ltp ${ltpPaise} is outside circuit ${limits.lower}-${limits.upper} for ${symbol}`,
        };
      }
      return { ok: true, tick: await savePrice(client, symbol, ltpPaise) };
    });
    if (result.ok) await publish([result.tick]);
    return result;
  });
}

// Runs in the write chain, so no price write can land between reading the snapshot and
// deliver() adding the subscriber. The snapshot is then never older than the next live tick.
export async function snapshotTicks(
  symbols: string[],
  deliver: (ticks: Tick[]) => void,
): Promise<void> {
  await enqueue(async () => {
    const { rows } = await pool.query<PriceRow>(
      `SELECT symbol, ltp_paise, seq, updated_at FROM prices
       WHERE symbol = ANY($1) ORDER BY symbol`,
      [symbols],
    );
    deliver(rows.map(toTick));
  });
}
