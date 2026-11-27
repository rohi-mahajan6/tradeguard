import type { Locator, Page } from '@playwright/test';
import { Header } from './Header';

export class OrdersPage {
  readonly header: Header;
  readonly message: Locator;
  readonly empty: Locator;

  constructor(private readonly page: Page) {
    this.header = new Header(page);
    this.message = page.getByTestId('orders-message');
    this.empty = page.getByTestId('orders-empty');
  }

  async goto(): Promise<void> {
    await this.page.goto('/orders.html');
  }

  row(id: number): Locator {
    return this.page.getByTestId(`order-row-${id}`);
  }

  status(id: number): Locator {
    return this.page.getByTestId(`order-status-${id}`);
  }

  fill(id: number): Locator {
    return this.page.getByTestId(`order-fill-${id}`);
  }

  reason(id: number): Locator {
    return this.page.getByTestId(`order-reason-${id}`);
  }

  cancelButton(id: number): Locator {
    return this.page.getByTestId(`order-cancel-${id}`);
  }

  async cancel(id: number): Promise<void> {
    await this.cancelButton(id).click();
  }
}
