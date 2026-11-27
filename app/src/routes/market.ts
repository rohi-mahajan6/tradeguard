import { Router } from 'express';
import { pool } from '../db/pool.js';
import { circuitLimits } from '../market/priceRules.js';

export const marketRouter = Router();

type InstrumentRow = {
  symbol: string;
  name: string;
  tick_size_paise: number;
  prev_close_paise: number;
  ltp_paise: number;
  seq: number;
  updated_at: Date;
};

const selectInstruments = `
  SELECT i.symbol, i.name, i.tick_size_paise, i.prev_close_paise, p.ltp_paise, p.seq, p.updated_at
  FROM instruments i JOIN prices p USING (symbol)`;

function toQuote(row: InstrumentRow) {
  const limits = circuitLimits(row.prev_close_paise, row.tick_size_paise);
  return {
    symbol: row.symbol,
    name: row.name,
    tickSize: row.tick_size_paise,
    prevClose: row.prev_close_paise,
    lowerCircuit: limits.lower,
    upperCircuit: limits.upper,
    ltp: row.ltp_paise,
    seq: row.seq,
    ts: row.updated_at.toISOString(),
  };
}

marketRouter.get('/market/instruments', async (_req, res) => {
  const { rows } = await pool.query<InstrumentRow>(`${selectInstruments} ORDER BY i.symbol`);
  res.json(rows.map(toQuote));
});

marketRouter.get('/market/quote/:symbol', async (req, res) => {
  const symbol = req.params.symbol.toUpperCase();
  const { rows } = await pool.query<InstrumentRow>(`${selectInstruments} WHERE i.symbol = $1`, [
    symbol,
  ]);
  const row = rows[0];
  if (!row) {
    res.status(404).json({ error: `unknown symbol ${symbol}` });
    return;
  }
  res.json(toQuote(row));
});
