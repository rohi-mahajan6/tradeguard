// JSON Schemas for every API response and WebSocket message. additionalProperties: false means a
// new, renamed or leaked field fails the contract check instead of slipping through unnoticed.

const paise = { type: 'integer' } as const;
const nonNegativePaise = { type: 'integer', minimum: 0 } as const;
const nullablePaise = { type: ['integer', 'null'] } as const;
const symbol = { type: 'string', pattern: '^[A-Z]{4}$' } as const;
const timestamp = { type: 'string', format: 'date-time' } as const;

function object(properties: Record<string, unknown>) {
  return {
    type: 'object',
    properties,
    required: Object.keys(properties),
    additionalProperties: false,
  };
}

const order = object({
  id: { type: 'integer', minimum: 1 },
  symbol,
  side: { enum: ['BUY', 'SELL'] },
  type: { enum: ['MARKET', 'LIMIT', 'SL'] },
  qty: { type: 'integer', minimum: 1, maximum: 10000 },
  price: nullablePaise,
  triggerPrice: nullablePaise,
  status: { enum: ['TRIGGER_PENDING', 'OPEN', 'EXECUTED', 'CANCELLED', 'REJECTED'] },
  rejectReason: { type: ['string', 'null'] },
  blocked: nonNegativePaise,
  fillPrice: nullablePaise,
  createdAt: timestamp,
  updatedAt: timestamp,
});

const quote = object({
  symbol,
  name: { type: 'string', minLength: 1 },
  tickSize: { type: 'integer', minimum: 1 },
  prevClose: { type: 'integer', minimum: 1 },
  lowerCircuit: { type: 'integer', minimum: 1 },
  upperCircuit: { type: 'integer', minimum: 1 },
  ltp: { type: 'integer', minimum: 1 },
  seq: { type: 'integer', minimum: 0 },
  ts: timestamp,
});

const tick = object({
  type: { const: 'tick' },
  symbol,
  ltp: { type: 'integer', minimum: 1 },
  seq: { type: 'integer', minimum: 0 },
  ts: timestamp,
});

export const schemas = {
  error: object({ error: { type: 'string', minLength: 1 } }),
  login: object({ token: { type: 'string', pattern: '^[\\w-]+\\.[\\w-]+\\.[\\w-]+$' } }),
  me: object({
    id: { type: 'integer', minimum: 1 },
    username: { type: 'string' },
    funds: object({ availablePaise: nonNegativePaise, blockedPaise: nonNegativePaise }),
  }),
  quote,
  instruments: { type: 'array', items: quote, minItems: 1 },
  order,
  orders: { type: 'array', items: order },
  rejection: object({ error: { type: 'string', minLength: 1 }, order }),
  portfolio: object({
    positions: {
      type: 'array',
      items: object({
        symbol,
        qty: { type: 'integer', minimum: 0 },
        avgPrice: nonNegativePaise,
        ltp: { type: 'integer', minimum: 1 },
        unrealizedPnl: paise,
        realizedPnl: paise,
      }),
    },
    totals: object({ unrealizedPnl: paise, realizedPnl: paise }),
  }),
  wsMessage: {
    oneOf: [
      tick,
      object({
        type: { enum: ['subscribed', 'unsubscribed'] },
        symbols: { type: 'array', items: symbol },
      }),
      object({ type: { const: 'error' }, message: { type: 'string', minLength: 1 } }),
    ],
  },
};

export type SchemaName = keyof typeof schemas;
