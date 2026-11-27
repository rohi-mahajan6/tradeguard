import WebSocket from 'ws';
import { schemaErrors } from './schema';

export type TickMessage = { type: 'tick'; symbol: string; ltp: number; seq: number; ts: string };
export type ServerMessage =
  | TickMessage
  | { type: 'subscribed' | 'unsubscribed'; symbols: string[] }
  | { type: 'error'; message: string };

type Waiter = {
  matches: (msg: ServerMessage) => boolean;
  resolve: (msg: ServerMessage) => void;
  from: number;
};

const DEFAULT_TIMEOUT_MS = 5000;

export class WsClient {
  // Every message since connect, in arrival order. Tests read this to check ordering.
  readonly messages: ServerMessage[] = [];
  // Messages that broke the wsMessage schema. Checked when the fixture closes the client, because
  // throwing inside the socket handler would only crash the handler, not fail the test.
  readonly contractErrors: string[] = [];
  private waiters: Waiter[] = [];

  private constructor(private readonly socket: WebSocket) {
    socket.on('message', (data) => {
      const msg = JSON.parse(data.toString()) as ServerMessage;
      const errors = schemaErrors('wsMessage', msg);
      if (errors.length) this.contractErrors.push(`${JSON.stringify(msg)}: ${errors.join('; ')}`);
      this.messages.push(msg);
      const index = this.messages.length - 1;
      this.waiters = this.waiters.filter((w) => {
        if (index < w.from || !w.matches(msg)) return true;
        w.resolve(msg);
        return false;
      });
    });
  }

  static connect(url: string): Promise<WsClient> {
    return new Promise((resolve, reject) => {
      const socket = new WebSocket(url);
      socket.once('open', () => resolve(new WsClient(socket)));
      socket.once('error', reject);
    });
  }

  send(message: object | string): void {
    this.socket.send(typeof message === 'string' ? message : JSON.stringify(message));
  }

  // Index to pass as `from`, so a wait only looks at messages that arrive after this point.
  mark(): number {
    return this.messages.length;
  }

  async subscribe(symbols: string[]): Promise<void> {
    const from = this.mark();
    this.send({ type: 'subscribe', symbols });
    await this.waitFor((m) => m.type === 'subscribed', `subscribed ack for ${symbols}`, { from });
  }

  async unsubscribe(symbols: string[]): Promise<void> {
    const from = this.mark();
    this.send({ type: 'unsubscribe', symbols });
    await this.waitFor((m) => m.type === 'unsubscribed', `unsubscribed ack for ${symbols}`, {
      from,
    });
  }

  // Resolves with the first message (at index >= from) that matches. Already received
  // messages count, so a message that arrived just before the call is not missed.
  waitFor<T extends ServerMessage = ServerMessage>(
    matches: (msg: ServerMessage) => boolean,
    description: string,
    { from = 0, timeoutMs = DEFAULT_TIMEOUT_MS } = {},
  ): Promise<T> {
    const existing = this.messages.slice(from).find(matches);
    if (existing) return Promise.resolve(existing as T);

    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.waiters = this.waiters.filter((w) => w !== waiter);
        const recent = this.messages.slice(-5).map((m) => JSON.stringify(m));
        reject(
          new Error(
            `timed out after ${timeoutMs}ms waiting for ${description}. last messages:\n${recent.join('\n')}`,
          ),
        );
      }, timeoutMs);
      const waiter: Waiter = {
        matches,
        from,
        resolve: (msg) => {
          clearTimeout(timer);
          resolve(msg as T);
        },
      };
      this.waiters.push(waiter);
    });
  }

  waitForTick(symbol: string, description: string, options: { from?: number } = {}) {
    return this.waitFor<TickMessage>(
      (m) => m.type === 'tick' && m.symbol === symbol,
      description,
      options,
    );
  }

  // Collects messages that arrive during a fixed window. Used only to prove something
  // does NOT happen (no ticks while paused); there is no event to wait for in that case.
  async collectFor(windowMs: number): Promise<ServerMessage[]> {
    const from = this.mark();
    await new Promise((resolve) => setTimeout(resolve, windowMs));
    return this.messages.slice(from);
  }

  ticks(symbol?: string): TickMessage[] {
    return this.messages.filter(
      (m): m is TickMessage => m.type === 'tick' && (!symbol || m.symbol === symbol),
    );
  }

  close(): void {
    this.socket.close();
  }
}
