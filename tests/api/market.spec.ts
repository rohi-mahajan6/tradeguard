import { expect, test } from '../fixtures';
import type { Quote } from '../helpers/apiClient';
import { instrument, instruments, TICK_SIZE } from '../test-data/instruments';

function expectValidPrice(quote: Quote): void {
  expect(quote.ltp % TICK_SIZE, `${quote.symbol} ltp ${quote.ltp} must be on tick`).toBe(0);
  expect(quote.ltp, `${quote.symbol} ltp below lower circuit`).toBeGreaterThanOrEqual(
    quote.lowerCircuit,
  );
  expect(quote.ltp, `${quote.symbol} ltp above upper circuit`).toBeLessThanOrEqual(
    quote.upperCircuit,
  );
}

test.describe('market data', { tag: '@market' }, () => {
  test(
    'instruments list has every symbol with the expected circuit limits',
    {
      tag: ['@smoke', '@critical'],
    },
    async ({ api, hooks }) => {
      await hooks.pauseFeed();
      const res = await api.instruments();
      expect(res.status()).toBe(200);
      const list: Quote[] = await res.json();

      expect(list.map((q) => q.symbol)).toEqual(instruments.map((i) => i.symbol));
      for (const expected of instruments) {
        const actual = list.find((q) => q.symbol === expected.symbol)!;
        expect(actual, `instrument ${expected.symbol}`).toMatchObject({
          name: expected.name,
          tickSize: TICK_SIZE,
          prevClose: expected.prevClose,
          lowerCircuit: expected.lowerCircuit,
          upperCircuit: expected.upperCircuit,
          // Right after reset, before any tick, the price is the previous close.
          ltp: expected.prevClose,
          seq: 0,
        });
      }
    },
  );

  test('quote matches the instruments list entry', async ({ api, hooks }) => {
    await hooks.pauseFeed();
    const list: Quote[] = await (await api.instruments()).json();
    for (const entry of list) {
      expect(await api.quoteOf(entry.symbol)).toEqual(entry);
    }
  });

  test('quote accepts a lowercase symbol', async ({ api }) => {
    const quote = await api.quoteOf('novx');
    expect(quote.symbol).toBe('NOVX');
  });

  test('quote for an unknown symbol returns 404', async ({ api }) => {
    const res = await api.quote('FAKE');
    expect(res.status()).toBe(404);
    expect(await res.json()).toEqual({ error: 'unknown symbol FAKE' });
  });

  test(
    'running feed moves prices and keeps them on tick and inside the circuit',
    {
      tag: ['@critical', '@bug-stale-price'],
    },
    async ({ api }) => {
      await expect
        .poll(async () => (await api.quoteOf('NOVX')).seq, { message: 'NOVX seq should advance' })
        .toBeGreaterThanOrEqual(2);

      const list: Quote[] = await (await api.instruments()).json();
      for (const quote of list) {
        expect(quote.seq, `${quote.symbol} should have ticked`).toBeGreaterThan(0);
        expectValidPrice(quote);
      }
    },
  );
});

test.describe('price test hook', { tag: ['@market', '@hooks'] }, () => {
  test.beforeEach(async ({ hooks }) => {
    await hooks.pauseFeed();
  });

  test('sets the price, bumps seq by one and is visible in the quote and the db', async ({
    api,
    hooks,
    db,
  }) => {
    const before = await api.quoteOf('NOVX');
    const tick = await hooks.setPrice('NOVX', 130000);

    expect(tick).toMatchObject({ symbol: 'NOVX', ltp: 130000, seq: before.seq + 1 });
    expect(await api.quoteOf('NOVX')).toMatchObject({ ltp: 130000, seq: before.seq + 1 });
    expect(await db.price('NOVX')).toEqual({ ltp: 130000, seq: before.seq + 1 });
  });

  test('accepts the exact circuit limits', async ({ hooks }) => {
    const { lowerCircuit, upperCircuit } = instrument('VEXA');
    expect((await hooks.setPrice('VEXA', upperCircuit)).ltp).toBe(upperCircuit);
    expect((await hooks.setPrice('VEXA', lowerCircuit)).ltp).toBe(lowerCircuit);
  });

  test('rejects one tick above the upper and below the lower circuit', async ({ hooks, db }) => {
    const { lowerCircuit, upperCircuit } = instrument('VEXA');
    const before = await db.price('VEXA');

    const above = await hooks.setPriceRaw({ symbol: 'VEXA', ltp: upperCircuit + TICK_SIZE });
    expect(above.status()).toBe(400);
    expect((await above.json()).error).toBe(
      `ltp ${upperCircuit + TICK_SIZE} is outside circuit ${lowerCircuit}-${upperCircuit} for VEXA`,
    );

    const below = await hooks.setPriceRaw({ symbol: 'VEXA', ltp: lowerCircuit - TICK_SIZE });
    expect(below.status()).toBe(400);

    expect(await db.price('VEXA'), 'rejected prices must not be saved').toEqual(before);
  });

  test('rejects a price that is not a multiple of the tick size', async ({ hooks }) => {
    const res = await hooks.setPriceRaw({ symbol: 'NOVX', ltp: 130002 });
    expect(res.status()).toBe(400);
    expect((await res.json()).error).toBe('ltp 130002 is not a multiple of tick size 5');
  });

  test('rejects an unknown symbol with 404', async ({ hooks }) => {
    const res = await hooks.setPriceRaw({ symbol: 'FAKE', ltp: 1000 });
    expect(res.status()).toBe(404);
  });

  const badBodies = [
    { name: 'missing ltp', body: { symbol: 'NOVX' } },
    { name: 'ltp as a string', body: { symbol: 'NOVX', ltp: '1300' } },
    { name: 'fractional ltp', body: { symbol: 'NOVX', ltp: 1300.5 } },
    { name: 'zero ltp', body: { symbol: 'NOVX', ltp: 0 } },
    { name: 'missing symbol', body: { ltp: 130000 } },
  ];
  for (const { name, body } of badBodies) {
    test(`returns 400 for ${name}`, async ({ hooks }) => {
      expect((await hooks.setPriceRaw(body)).status()).toBe(400);
    });
  }

  test('reset restores previous close and seq 0', async ({ api, hooks }) => {
    await hooks.setPrice('ZENT', 50000);
    await hooks.reset();
    await hooks.pauseFeed();
    expect(await api.quoteOf('ZENT')).toMatchObject({
      ltp: instrument('ZENT').prevClose,
      seq: 0,
    });
  });
});
