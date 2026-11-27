// Order request bodies. Prices are paise.
export const MAX_QTY = 10000;

export const orders = {
  marketBuy: (symbol: string, qty: number) => ({ symbol, side: 'BUY', type: 'MARKET', qty }),
  marketSell: (symbol: string, qty: number) => ({ symbol, side: 'SELL', type: 'MARKET', qty }),
  limitBuy: (symbol: string, qty: number, price: number) => ({
    symbol,
    side: 'BUY',
    type: 'LIMIT',
    qty,
    price,
  }),
  limitSell: (symbol: string, qty: number, price: number) => ({
    symbol,
    side: 'SELL',
    type: 'LIMIT',
    qty,
    price,
  }),
  slBuy: (symbol: string, qty: number, price: number, triggerPrice: number) => ({
    symbol,
    side: 'BUY',
    type: 'SL',
    qty,
    price,
    triggerPrice,
  }),
  slSell: (symbol: string, qty: number, price: number, triggerPrice: number) => ({
    symbol,
    side: 'SELL',
    type: 'SL',
    qty,
    price,
    triggerPrice,
  }),
};

// holder1 starts with these, from the seed script.
export const holder1Holdings = {
  NOVX: { qty: 10, avgPrice: 120000 },
  ZENT: { qty: 50, avgPrice: 45000 },
} as const;
