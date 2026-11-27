import { bugs } from '../bugs.js';
import { pool } from '../db/pool.js';

export type Position = {
  symbol: string;
  qty: number;
  avgPrice: number;
  ltp: number;
  unrealizedPnl: number;
  realizedPnl: number;
};

export function unrealizedPnl(qty: number, avgPrice: number, ltp: number): number {
  // BUG_PNL_ROUNDING: rounds the per-share gain to whole rupees before multiplying by qty.
  if (bugs.pnlRounding) return Math.round((ltp - avgPrice) / 100) * 100 * qty;
  return (ltp - avgPrice) * qty;
}

export async function getPortfolio(userId: number) {
  const { rows } = await pool.query<{
    symbol: string;
    qty: number;
    avg_price_paise: number;
    realized_pnl_paise: number;
    ltp_paise: number;
  }>(
    `SELECT h.symbol, h.qty, h.avg_price_paise, h.realized_pnl_paise, p.ltp_paise
     FROM holdings h JOIN prices p USING (symbol)
     WHERE h.user_id = $1
     ORDER BY h.symbol`,
    [userId],
  );
  const positions: Position[] = rows.map((r) => ({
    symbol: r.symbol,
    qty: r.qty,
    avgPrice: r.avg_price_paise,
    ltp: r.ltp_paise,
    unrealizedPnl: unrealizedPnl(r.qty, r.avg_price_paise, r.ltp_paise),
    realizedPnl: r.realized_pnl_paise,
  }));
  return {
    positions,
    totals: {
      unrealizedPnl: positions.reduce((sum, p) => sum + p.unrealizedPnl, 0),
      realizedPnl: positions.reduce((sum, p) => sum + p.realizedPnl, 0),
    },
  };
}
