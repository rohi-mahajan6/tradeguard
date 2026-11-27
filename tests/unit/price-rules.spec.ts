import { expect, test } from '@playwright/test';
import {
  circuitLimits,
  isOnTick,
  isWithinCircuit,
  nextPrice,
  roundToTick,
} from '../../app/src/market/priceRules';

const TICK = 5;

test.describe('circuit limits', { tag: '@unit' }, () => {
  // prev close -> [lower, upper], worked out by hand: +/-20%, then upper rounded down and lower
  // rounded up to the tick.
  const cases = [
    { prevClose: 10000, lower: 8000, upper: 12000 }, // exact, no rounding needed
    { prevClose: 125000, lower: 100000, upper: 150000 },
    { prevClose: 61020, lower: 48820, upper: 73220 }, // 48816 up, 73224 down
    { prevClose: 7290, lower: 5835, upper: 8745 }, // 5832 up, 8748 down
  ];
  for (const { prevClose, lower, upper } of cases) {
    test(`prev close ${prevClose} gives ${lower}-${upper}`, () => {
      expect(circuitLimits(prevClose, TICK)).toEqual({ lower, upper });
    });
  }
});

test.describe('tick and circuit checks', { tag: '@unit' }, () => {
  test('a price is on tick only when it is a whole multiple of the tick size', () => {
    expect(isOnTick(125005, TICK)).toBe(true);
    expect(isOnTick(125003, TICK)).toBe(false);
    expect(isOnTick(125005.5, TICK)).toBe(false);
  });

  test('both circuit limits are inside the circuit, one tick beyond is not', () => {
    const limits = { lower: 8000, upper: 12000 };
    expect(isWithinCircuit(8000, limits)).toBe(true);
    expect(isWithinCircuit(12000, limits)).toBe(true);
    expect(isWithinCircuit(7995, limits)).toBe(false);
    expect(isWithinCircuit(12005, limits)).toBe(false);
  });

  test('roundToTick rounds to the nearest tick', () => {
    expect(roundToTick(10012, TICK)).toBe(10010);
    expect(roundToTick(10013, TICK)).toBe(10015);
  });
});

test.describe('random walk step', { tag: '@unit' }, () => {
  const limits = { lower: 8000, upper: 12000 };

  test('a middle random value leaves the price unchanged', () => {
    expect(nextPrice(10000, TICK, limits, () => 0.5)).toBe(10000);
  });

  test('the largest moves are 0.5% each way, rounded to the tick', () => {
    expect(nextPrice(10000, TICK, limits, () => 0)).toBe(9950);
    expect(nextPrice(10000, TICK, limits, () => 0.999999)).toBe(10050);
  });

  test('a move past a circuit limit is clamped to the limit', () => {
    expect(nextPrice(12000, TICK, limits, () => 0.999999)).toBe(12000);
    expect(nextPrice(8000, TICK, limits, () => 0)).toBe(8000);
  });
});
