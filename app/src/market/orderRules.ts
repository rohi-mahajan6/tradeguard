import { circuitLimits, isOnTick, isWithinCircuit } from './priceRules.js';

export const MAX_QTY = 10000;
export const SIDES = ['BUY', 'SELL'] as const;
export const ORDER_TYPES = ['MARKET', 'LIMIT', 'SL'] as const;
export const LIVE_STATUSES = ['OPEN', 'TRIGGER_PENDING'] as const;

export type Side = (typeof SIDES)[number];
export type OrderType = (typeof ORDER_TYPES)[number];
export type OrderStatus = 'TRIGGER_PENDING' | 'OPEN' | 'EXECUTED' | 'CANCELLED' | 'REJECTED';

export type OrderInput = {
  symbol: string;
  side: Side;
  type: OrderType;
  qty: number;
  price: number | null;
  triggerPrice: number | null;
};

export type ParseResult = { ok: true; input: OrderInput } | { ok: false; error: string };

function isPositiveInteger(value: unknown): value is number {
  return Number.isInteger(value) && (value as number) > 0;
}

// Shape checks only. Malformed input is answered with 400 and never saved.
export function parseOrder(body: unknown): ParseResult {
  if (typeof body !== 'object' || body === null) {
    return { ok: false, error: 'request body must be a JSON object' };
  }
  const { symbol, side, type, qty, price, triggerPrice } = body as Record<string, unknown>;

  if (typeof symbol !== 'string' || !symbol) return { ok: false, error: 'symbol is required' };
  if (!SIDES.includes(side as Side)) return { ok: false, error: 'side must be BUY or SELL' };
  if (!ORDER_TYPES.includes(type as OrderType)) {
    return { ok: false, error: 'type must be MARKET, LIMIT or SL' };
  }
  if (!isPositiveInteger(qty) || qty > MAX_QTY) {
    return { ok: false, error: `qty must be a whole number from 1 to ${MAX_QTY}` };
  }

  const hasPrice = price !== undefined && price !== null;
  const hasTrigger = triggerPrice !== undefined && triggerPrice !== null;
  if (type === 'MARKET' && hasPrice) {
    return { ok: false, error: 'price is not allowed for MARKET orders' };
  }
  if (type !== 'MARKET' && !hasPrice) {
    return { ok: false, error: 'price is required for LIMIT and SL orders' };
  }
  if (hasPrice && !isPositiveInteger(price)) {
    return { ok: false, error: 'price must be a positive integer in paise' };
  }
  if (type === 'SL' && !hasTrigger) {
    return { ok: false, error: 'triggerPrice is required for SL orders' };
  }
  if (type !== 'SL' && hasTrigger) {
    return { ok: false, error: 'triggerPrice is only allowed for SL orders' };
  }
  if (hasTrigger && !isPositiveInteger(triggerPrice)) {
    return { ok: false, error: 'triggerPrice must be a positive integer in paise' };
  }

  return {
    ok: true,
    input: {
      symbol: symbol.toUpperCase(),
      side: side as Side,
      type: type as OrderType,
      qty,
      price: hasPrice ? (price as number) : null,
      triggerPrice: hasTrigger ? (triggerPrice as number) : null,
    },
  };
}

// Price checks that need the instrument. Returns an error message, or undefined when valid.
export function checkPrices(
  input: OrderInput,
  instrument: { tickSizePaise: number; prevClosePaise: number },
): string | undefined {
  const limits = circuitLimits(instrument.prevClosePaise, instrument.tickSizePaise);
  const fields = [
    ['price', input.price],
    ['triggerPrice', input.triggerPrice],
  ] as const;

  for (const [name, value] of fields) {
    if (value === null) continue;
    if (!isOnTick(value, instrument.tickSizePaise)) {
      return `${name} ${value} is not a multiple of tick size ${instrument.tickSizePaise}`;
    }
    if (!isWithinCircuit(value, limits)) {
      return `${name} ${value} is outside circuit ${limits.lower}-${limits.upper} for ${input.symbol}`;
    }
  }

  if (input.type === 'SL') {
    const trigger = input.triggerPrice!;
    const price = input.price!;
    if (input.side === 'BUY' && trigger > price) {
      return `BUY SL needs triggerPrice <= price (got triggerPrice ${trigger}, price ${price})`;
    }
    if (input.side === 'SELL' && trigger < price) {
      return `SELL SL needs triggerPrice >= price (got triggerPrice ${trigger}, price ${price})`;
    }
  }
  return undefined;
}

export type LiveOrder = {
  side: Side;
  status: OrderStatus;
  price: number;
  triggerPrice: number | null;
};

// What a price does to a live LIMIT or SL order. An SL that triggers becomes a LIMIT order at
// its price, and can execute on the same tick if the price also satisfies the limit.
export function matchAction(order: LiveOrder, ltp: number): { trigger: boolean; execute: boolean } {
  let trigger = false;
  if (order.status === 'TRIGGER_PENDING') {
    const hit = order.side === 'BUY' ? ltp >= order.triggerPrice! : ltp <= order.triggerPrice!;
    if (!hit) return { trigger: false, execute: false };
    trigger = true;
  }
  const execute = order.side === 'BUY' ? ltp <= order.price : ltp >= order.price;
  return { trigger, execute };
}

// The one rounding rule for average price: nearest paise, halves round up.
export function newAveragePrice(
  heldQty: number,
  heldAvg: number,
  boughtQty: number,
  boughtPrice: number,
): number {
  return Math.round((heldQty * heldAvg + boughtQty * boughtPrice) / (heldQty + boughtQty));
}
