import { expect, type APIRequestContext, type APIResponse } from '@playwright/test';
import type { TickMessage } from './wsClient';

export class TestHooks {
  constructor(private readonly request: APIRequestContext) {}

  private async expectOk(res: APIResponse, action: string): Promise<void> {
    expect(res.status(), `${action}: ${await res.text()}`).toBe(200);
  }

  async reset(): Promise<void> {
    await this.expectOk(await this.request.post('/test/reset'), 'reset');
  }

  setPriceRaw(body: unknown): Promise<APIResponse> {
    return this.request.post('/test/price', { data: body });
  }

  async setPrice(symbol: string, ltp: number): Promise<Omit<TickMessage, 'type'>> {
    const res = await this.setPriceRaw({ symbol, ltp });
    await this.expectOk(res, `set ${symbol} to ${ltp}`);
    return res.json();
  }

  async pauseFeed(): Promise<void> {
    await this.expectOk(await this.request.post('/test/feed/pause'), 'pause feed');
  }

  async resumeFeed(): Promise<void> {
    await this.expectOk(await this.request.post('/test/feed/resume'), 'resume feed');
  }
}
