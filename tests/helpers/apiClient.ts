import { expect, type APIRequestContext, type APIResponse } from '@playwright/test';
import { env } from './env';
import { expectSchema } from './schema';

function bearer(token: string | undefined): Record<string, string> {
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export class ApiClient {
  constructor(private readonly request: APIRequestContext) {}

  login(username: unknown, password: unknown): Promise<APIResponse> {
    return this.request.post('/auth/login', { data: { username, password } });
  }

  // For bodies that must not be sent as JSON-encoded objects, such as broken JSON.
  loginRaw(body: string): Promise<APIResponse> {
    return this.request.post('/auth/login', {
      headers: { 'Content-Type': 'application/json' },
      data: body,
    });
  }

  async tokenFor(username: string, password = env.seedPassword): Promise<string> {
    const res = await this.login(username, password);
    expect(res.status(), `login as ${username}: ${await res.text()}`).toBe(200);
    const body = await res.json();
    expectSchema(body, 'login', `login as ${username}`);
    return body.token;
  }

  me(token?: string, headers: Record<string, string> = bearer(token)): Promise<APIResponse> {
    return this.request.get('/me', { headers });
  }

  instruments(): Promise<APIResponse> {
    return this.request.get('/market/instruments');
  }

  quote(symbol: string): Promise<APIResponse> {
    return this.request.get(`/market/quote/${symbol}`);
  }

  async quoteOf(symbol: string): Promise<Quote> {
    const res = await this.quote(symbol);
    expect(res.status(), `quote for ${symbol}`).toBe(200);
    const quote = await res.json();
    expectSchema(quote, 'quote', `GET /market/quote/${symbol}`);
    return quote;
  }
}

export type Quote = {
  symbol: string;
  name: string;
  tickSize: number;
  prevClose: number;
  lowerCircuit: number;
  upperCircuit: number;
  ltp: number;
  seq: number;
  ts: string;
};
