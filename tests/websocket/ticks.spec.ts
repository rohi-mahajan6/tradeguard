import { expect, test } from '../fixtures';
import type { TickMessage } from '../helpers/wsClient';
import { instrument, instruments, QUIET_WINDOW_MS, TICK_SIZE } from '../test-data/instruments';

const USAGE_ERROR = 'expected {"type":"subscribe"|"unsubscribe","symbols":["NOVX", ...]}';

function expectConsecutiveSeq(ticks: TickMessage[], symbol: string): void {
  for (let i = 1; i < ticks.length; i++) {
    expect(
      ticks[i]!.seq,
      `${symbol} tick ${i}: seq ${ticks[i]!.seq} should follow ${ticks[i - 1]!.seq}`,
    ).toBe(ticks[i - 1]!.seq + 1);
  }
}

test.describe('subscribe', { tag: '@ws' }, () => {
  test(
    'subscribe returns an ack and a snapshot equal to the current quote',
    {
      tag: ['@smoke', '@critical'],
    },
    async ({ openWs, api, hooks }) => {
      await hooks.pauseFeed();
      const quote = await api.quoteOf('NOVX');
      const ws = await openWs();

      await ws.subscribe(['NOVX']);
      const snapshot = await ws.waitForTick('NOVX', 'NOVX snapshot');

      expect(ws.messages[0]).toEqual({ type: 'subscribed', symbols: ['NOVX'] });
      expect(snapshot).toEqual({
        type: 'tick',
        symbol: 'NOVX',
        ltp: quote.ltp,
        seq: quote.seq,
        ts: quote.ts,
      });
    },
  );

  test('symbols are case-insensitive', async ({ openWs }) => {
    const ws = await openWs();
    await ws.subscribe(['kavi']);
    expect(ws.messages[0]).toEqual({ type: 'subscribed', symbols: ['KAVI'] });
  });

  test('unknown symbols get an error while known ones are still subscribed', async ({ openWs }) => {
    const ws = await openWs();
    ws.send({ type: 'subscribe', symbols: ['NOVX', 'FAKE'] });
    const error = await ws.waitFor((m) => m.type === 'error', 'unknown symbol error');
    const ack = await ws.waitFor((m) => m.type === 'subscribed', 'subscribed ack');

    expect(error).toEqual({ type: 'error', message: 'unknown symbol FAKE' });
    expect(ack).toEqual({ type: 'subscribed', symbols: ['NOVX'] });
  });

  const badMessages = [
    { name: 'invalid JSON', raw: 'not json' },
    { name: 'unknown type', raw: '{"type":"dance","symbols":["NOVX"]}' },
    { name: 'missing symbols', raw: '{"type":"subscribe"}' },
    { name: 'empty symbols', raw: '{"type":"subscribe","symbols":[]}' },
    { name: 'non-string symbol', raw: '{"type":"subscribe","symbols":[42]}' },
  ];
  for (const { name, raw } of badMessages) {
    test(`${name} gets a usage error and the connection stays usable`, async ({ openWs }) => {
      const ws = await openWs();
      ws.send(raw);
      expect(await ws.waitFor((m) => m.type === 'error', `error for ${name}`)).toEqual({
        type: 'error',
        message: USAGE_ERROR,
      });
      await ws.subscribe(['NOVX']);
    });
  }
});

test.describe('live ticks', { tag: '@ws' }, () => {
  test(
    'ticks for a symbol arrive with seq increasing by exactly one',
    {
      tag: ['@critical', '@bug-out-of-order-ticks'],
    },
    async ({ openWs }) => {
      const ws = await openWs();
      await ws.subscribe(['NOVX']);
      await ws.waitFor(() => ws.ticks('NOVX').length >= 4, 'snapshot plus 3 live NOVX ticks');

      const ticks = ws.ticks('NOVX');
      expectConsecutiveSeq(ticks, 'NOVX');
      const { lowerCircuit, upperCircuit } = instrument('NOVX');
      for (const tick of ticks) {
        expect(tick.ltp % TICK_SIZE, `ltp ${tick.ltp} on tick`).toBe(0);
        expect(tick.ltp).toBeGreaterThanOrEqual(lowerCircuit);
        expect(tick.ltp).toBeLessThanOrEqual(upperCircuit);
      }
    },
  );

  test('tick message has exactly the documented fields', async ({ openWs }) => {
    const ws = await openWs();
    await ws.subscribe(['ZENT']);
    const tick = await ws.waitForTick('ZENT', 'ZENT tick');

    expect(Object.keys(tick).sort()).toEqual(['ltp', 'seq', 'symbol', 'ts', 'type']);
    expect(Number.isInteger(tick.ltp), 'ltp is integer paise').toBe(true);
    expect(new Date(tick.ts).toISOString()).toBe(tick.ts);
  });

  test(
    'every symbol keeps ticking (no stale symbol)',
    { tag: ['@critical', '@bug-stale-price'] },
    async ({ openWs }) => {
      const symbols = instruments.map((i) => i.symbol);
      const ws = await openWs();
      await ws.subscribe(symbols);

      // Snapshot plus at least 2 live ticks each.
      await ws.waitFor(
        () => symbols.every((s) => ws.ticks(s).length >= 3),
        'at least 3 ticks for every symbol',
      );
      for (const symbol of symbols) {
        const ticks = ws.ticks(symbol);
        expectConsecutiveSeq(ticks, symbol);
        expect(ticks.at(-1)!.seq, `${symbol} seq should advance`).toBeGreaterThan(ticks[0]!.seq);
      }
    },
  );

  test('a client only receives ticks for the symbols it subscribed to', async ({ openWs }) => {
    const ws = await openWs();
    await ws.subscribe(['NOVX', 'SOLR']);
    await ws.waitFor(() => ws.ticks('NOVX').length >= 3, '3 NOVX ticks');

    const received = new Set(ws.ticks().map((t) => t.symbol));
    expect([...received].sort()).toEqual(['NOVX', 'SOLR']);
  });

  test('unsubscribe stops ticks for that symbol only', async ({ openWs }) => {
    const ws = await openWs();
    await ws.subscribe(['NOVX', 'ZENT']);
    await ws.unsubscribe(['NOVX']);

    const from = ws.mark();
    await ws.waitFor(
      () => ws.messages.slice(from).filter((m) => m.type === 'tick').length >= 2,
      'two ticks after unsubscribe',
    );
    const after = ws.messages.slice(from);
    expect(after.filter((m) => m.type === 'tick' && m.symbol === 'NOVX')).toEqual([]);
    expect(after.some((m) => m.type === 'tick' && m.symbol === 'ZENT')).toBe(true);
  });
});

test.describe('feed control', { tag: ['@ws', '@hooks'] }, () => {
  test('paused feed sends no new ticks', { tag: '@critical' }, async ({ openWs, hooks, db }) => {
    const ws = await openWs();
    await ws.subscribe(['NOVX']);
    await hooks.pauseFeed();
    const { seq: seqAtPause } = await db.price('NOVX');

    // A tick that committed just before the pause may still be on the wire, so the check is on
    // seq: nothing newer than what the database held at pause time may arrive.
    await ws.collectFor(QUIET_WINDOW_MS);
    const newer = ws.ticks('NOVX').filter((t) => t.seq > seqAtPause);
    expect(newer, `ticks after pause (seq at pause ${seqAtPause})`).toEqual([]);
    expect(await db.price('NOVX'), 'db price must not move while paused').toMatchObject({
      seq: seqAtPause,
    });
  });

  test(
    'a set price reaches subscribers as one tick, even while paused',
    {
      tag: '@critical',
    },
    async ({ openWs, hooks }) => {
      await hooks.pauseFeed();
      const novx = await openWs();
      const zent = await openWs();
      await novx.subscribe(['NOVX']);
      await zent.subscribe(['ZENT']);
      const snapshot = await novx.waitForTick('NOVX', 'NOVX snapshot');
      // The snapshot follows the subscribed ack, so marking before it lands would count it below.
      await zent.waitForTick('ZENT', 'ZENT snapshot');

      const from = novx.mark();
      const zentFrom = zent.mark();
      const set = await hooks.setPrice('NOVX', 131000);
      const tick = await novx.waitForTick('NOVX', 'tick for the set price', { from });

      expect(tick).toEqual({ type: 'tick', ...set });
      expect(tick.seq).toBe(snapshot.seq + 1);

      // The feed is paused, so nothing else should arrive for either client.
      await novx.collectFor(QUIET_WINDOW_MS);
      expect(novx.messages.slice(from), 'exactly one NOVX tick').toHaveLength(1);
      expect(zent.messages.slice(zentFrom), 'ZENT subscriber gets nothing').toEqual([]);
    },
  );

  test('resume starts ticks again with no gap in seq', async ({ openWs, hooks }) => {
    await hooks.pauseFeed();
    const ws = await openWs();
    await ws.subscribe(['LUMA']);
    const snapshot = await ws.waitForTick('LUMA', 'LUMA snapshot');

    await hooks.resumeFeed();
    const next = await ws.waitForTick('LUMA', 'first tick after resume', { from: ws.mark() });
    expect(next.seq).toBe(snapshot.seq + 1);
  });
});
