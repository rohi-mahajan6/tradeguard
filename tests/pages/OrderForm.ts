import type { Locator, Page } from '@playwright/test';

// Amounts are typed as the user would type them, in rupees ("1230.00").
export type OrderFormInput = {
  symbol: string;
  side: 'BUY' | 'SELL';
  type: 'MARKET' | 'LIMIT' | 'SL';
  qty: string;
  price?: string;
  trigger?: string;
};

export class OrderForm {
  readonly symbol: Locator;
  readonly side: Locator;
  readonly type: Locator;
  readonly qty: Locator;
  readonly price: Locator;
  readonly trigger: Locator;
  readonly submit: Locator;
  readonly message: Locator;

  constructor(page: Page) {
    this.symbol = page.getByTestId('order-symbol');
    this.side = page.getByTestId('order-side');
    this.type = page.getByTestId('order-type');
    this.qty = page.getByTestId('order-qty');
    this.price = page.getByTestId('order-price');
    this.trigger = page.getByTestId('order-trigger');
    this.submit = page.getByTestId('order-submit');
    this.message = page.getByTestId('order-message');
  }

  async fill(input: OrderFormInput): Promise<void> {
    await this.symbol.selectOption(input.symbol);
    await this.side.selectOption(input.side);
    await this.type.selectOption(input.type);
    await this.qty.fill(input.qty);
    if (input.price !== undefined) await this.price.fill(input.price);
    if (input.trigger !== undefined) await this.trigger.fill(input.trigger);
  }

  async place(input: OrderFormInput): Promise<void> {
    await this.fill(input);
    await this.submit.click();
  }

  // The confirmation reads "Order 12 OPEN" or "Order 12 REJECTED: ...".
  async placedOrderId(): Promise<number> {
    const text = await this.message.textContent();
    const match = /^Order (\d+) /.exec(text ?? '');
    if (!match) throw new Error(`no order id in message "${text}"`);
    return Number(match[1]);
  }
}
