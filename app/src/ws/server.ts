import type { Server } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import { onTick, snapshotTicks, type Tick } from '../services/priceFeed.js';

type ClientMessage = { type: 'subscribe' | 'unsubscribe'; symbols: string[] };

const USAGE = 'expected {"type":"subscribe"|"unsubscribe","symbols":["NOVX", ...]}';

function send(socket: WebSocket, message: object): void {
  if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
}

function parseMessage(raw: string): ClientMessage | undefined {
  let msg: unknown;
  try {
    msg = JSON.parse(raw);
  } catch {
    return undefined;
  }
  if (typeof msg !== 'object' || msg === null) return undefined;
  const { type, symbols } = msg as Record<string, unknown>;
  if (type !== 'subscribe' && type !== 'unsubscribe') return undefined;
  if (!Array.isArray(symbols) || symbols.length === 0) return undefined;
  if (!symbols.every((s) => typeof s === 'string')) return undefined;
  return { type, symbols: symbols.map((s: string) => s.toUpperCase()) };
}

export function startWsServer(server: Server): WebSocketServer {
  const wss = new WebSocketServer({ server, path: '/ws' });
  const subscriptions = new Map<WebSocket, Set<string>>();

  async function subscribe(socket: WebSocket, symbols: string[]): Promise<void> {
    await snapshotTicks(symbols, (ticks: Tick[]) => {
      const subscribed = subscriptions.get(socket);
      if (!subscribed) return;
      const known = ticks.map((t) => t.symbol);
      for (const symbol of symbols.filter((s) => !known.includes(s))) {
        send(socket, { type: 'error', message: `unknown symbol ${symbol}` });
      }
      if (known.length === 0) return;
      for (const symbol of known) subscribed.add(symbol);
      send(socket, { type: 'subscribed', symbols: known });
      for (const tick of ticks) send(socket, { type: 'tick', ...tick });
    });
  }

  function unsubscribe(socket: WebSocket, symbols: string[]): void {
    const subscribed = subscriptions.get(socket);
    for (const symbol of symbols) subscribed?.delete(symbol);
    send(socket, { type: 'unsubscribed', symbols });
  }

  wss.on('connection', (socket) => {
    subscriptions.set(socket, new Set());
    console.log(`ws client connected (${subscriptions.size} open)`);

    socket.on('message', (data) => {
      const msg = parseMessage(data.toString());
      if (!msg) {
        send(socket, { type: 'error', message: USAGE });
      } else if (msg.type === 'subscribe') {
        subscribe(socket, msg.symbols).catch((err: Error) => {
          console.error(`ws subscribe failed: ${err.message}`);
          send(socket, { type: 'error', message: 'subscribe failed' });
        });
      } else {
        unsubscribe(socket, msg.symbols);
      }
    });

    socket.on('close', () => {
      subscriptions.delete(socket);
      console.log(`ws client disconnected (${subscriptions.size} open)`);
    });
  });

  onTick((tick) => {
    for (const [socket, symbols] of subscriptions) {
      if (symbols.has(tick.symbol)) send(socket, { type: 'tick', ...tick });
    }
  });

  return wss;
}
