import type { Locator, Page } from '@playwright/test';
import { Header } from './Header';
import { OrderForm } from './OrderForm';

export class MarketPage {
  readonly header: Header;
  readonly orderForm: OrderForm;
  readonly feedStatus: Locator;

  constructor(private readonly page: Page) {
    this.header = new Header(page);
    this.orderForm = new OrderForm(page);
    this.feedStatus = page.getByTestId('feed-status');
  }

  async goto(): Promise<void> {
    await this.page.goto('/market.html');
  }

  row(symbol: string): Locator {
    return this.page.getByTestId(`quote-row-${symbol}`);
  }

  ltp(symbol: string): Locator {
    return this.page.getByTestId(`quote-ltp-${symbol}`);
  }

  change(symbol: string): Locator {
    return this.page.getByTestId(`quote-change-${symbol}`);
  }

  changePct(symbol: string): Locator {
    return this.page.getByTestId(`quote-change-pct-${symbol}`);
  }

  async trade(symbol: string): Promise<void> {
    await this.page.getByTestId(`trade-${symbol}`).click();
  }
}
