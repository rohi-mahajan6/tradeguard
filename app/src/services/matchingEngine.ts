import { liveOrderIds, matchOrder } from './orderService.js';
import { onTick, type Tick } from './priceFeed.js';

async function matchTick(tick: Tick): Promise<void> {
  for (const orderId of await liveOrderIds(tick.symbol)) {
    try {
      await matchOrder(orderId, tick.ltp);
    } catch (err) {
      // One broken order must not stop the others on this tick, or the feed itself.
      console.error(
        `matching order ${orderId} on ${tick.symbol} @ ${tick.ltp} failed: ${(err as Error).message}`,
      );
    }
  }
}

export function startMatching(): void {
  onTick(matchTick);
}
