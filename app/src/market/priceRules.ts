export const CIRCUIT_PERCENT = 20;
export const MAX_MOVE_PERCENT = 0.5;

export type CircuitLimits = { lower: number; upper: number };

// Upper rounds down and lower rounds up, so both limits are themselves valid tick prices.
export function circuitLimits(prevClosePaise: number, tickSizePaise: number): CircuitLimits {
  const upper = (prevClosePaise * (100 + CIRCUIT_PERCENT)) / 100;
  const lower = (prevClosePaise * (100 - CIRCUIT_PERCENT)) / 100;
  return {
    lower: Math.ceil(lower / tickSizePaise) * tickSizePaise,
    upper: Math.floor(upper / tickSizePaise) * tickSizePaise,
  };
}

export function isOnTick(pricePaise: number, tickSizePaise: number): boolean {
  return Number.isInteger(pricePaise) && pricePaise % tickSizePaise === 0;
}

export function isWithinCircuit(pricePaise: number, limits: CircuitLimits): boolean {
  return pricePaise >= limits.lower && pricePaise <= limits.upper;
}

export function roundToTick(pricePaise: number, tickSizePaise: number): number {
  return Math.round(pricePaise / tickSizePaise) * tickSizePaise;
}

// random is a parameter so a test can pass a fixed value and get a predictable price.
export function nextPrice(
  ltpPaise: number,
  tickSizePaise: number,
  limits: CircuitLimits,
  random: () => number = Math.random,
): number {
  const movePercent = (random() * 2 - 1) * MAX_MOVE_PERCENT;
  const moved = roundToTick(ltpPaise * (1 + movePercent / 100), tickSizePaise);
  return Math.min(Math.max(moved, limits.lower), limits.upper);
}
