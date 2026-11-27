import { expect, type APIRequestContext, type APIResponse } from '@playwright/test';
import { expectSchema } from './schema';

export type Order = {
  id: number;
  symbol: string;
  side: 'BUY' | 'SELL';
  type: 'MARKET' | 'LIMIT' | 'SL';
  qty: number;
  price: number | null;
  triggerPrice: number | null;
  status: 'TRIGGER_PENDING' | 'OPEN' | 'EXECUTED' | 'CANCELLED' | 'REJECTED';
  rejectReason: string | null;
  blocked: number;
  fillPrice: number | null;
  createdAt: string;
  updatedAt: string;
};

export type Funds = { availablePaise: number; blockedPaise: number };

export type Portfolio = {
  positions: {
    symbol: string;
    qty: number;
    avgPrice: number;
    ltp: number;
    unrealizedPnl: number;
    realizedPnl: number;
  }[];
  totals: { unrealizedPnl: number; realizedPnl: number };
};

// One logged-in user. Every call sends that user's token.
export class Trader {
  constructor(
    private readonly request: APIRequestContext,
    readonly username: string,
    private readonly token: string,
  ) {}

  private get headers() {
    return { Authorization: `Bearer ${this.token}` };
  }

  placeOrder(body: unknown): Promise<APIResponse> {
    return this.request.post('/orders', { headers: this.headers, data: body });
  }

  // Sends the body exactly as given, for broken JSON or a wrong content type.
  placeOrderRaw(body: string, contentType = 'application/json'): Promise<APIResponse> {
    return this.request.post('/orders', {
      headers: { ...this.headers, 'Content-Type': contentType },
      data: body,
    });
  }

  // Places an order that must be accepted (201) and returns it.
  async place(body: object): Promise<Order> {
    const res = await this.placeOrder(body);
    expect(
      res.status(),
      `${this.username} place ${JSON.stringify(body)}: ${await res.text()}`,
    ).toBe(201);
    const order = await res.json();
    expectSchema(order, 'order', `POST /orders for ${this.username}`);
    return order;
  }

  cancelOrder(id: number | string): Promise<APIResponse> {
    return this.request.post(`/orders/${id}/cancel`, { headers: this.headers });
  }

  getOrder(id: number | string): Promise<APIResponse> {
    return this.request.get(`/orders/${id}`, { headers: this.headers });
  }

  async order(id: number): Promise<Order> {
    const res = await this.getOrder(id);
    expect(res.status(), `get order ${id} for ${this.username}`).toBe(200);
    const order = await res.json();
    expectSchema(order, 'order', `GET /orders/${id}`);
    return order;
  }

  async orders(): Promise<Order[]> {
    const list = await (await this.request.get('/orders', { headers: this.headers })).json();
    expectSchema(list, 'orders', `GET /orders for ${this.username}`);
    return list;
  }

  async funds(): Promise<Funds> {
    const me = await (await this.request.get('/me', { headers: this.headers })).json();
    expectSchema(me, 'me', `GET /me for ${this.username}`);
    return me.funds;
  }

  async portfolio(): Promise<Portfolio> {
    const res = await this.request.get('/portfolio', { headers: this.headers });
    expect(res.status(), `portfolio for ${this.username}`).toBe(200);
    const portfolio = await res.json();
    expectSchema(portfolio, 'portfolio', `GET /portfolio for ${this.username}`);
    return portfolio;
  }
}
