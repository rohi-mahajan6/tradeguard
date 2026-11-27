import type { Locator, Page } from '@playwright/test';
import { Header } from './Header';

type PositionField = 'qty' | 'avg' | 'ltp' | 'unrealized' | 'realized';

export class PortfolioPage {
  readonly header: Header;
  readonly empty: Locator;
  readonly totalUnrealized: Locator;
  readonly totalRealized: Locator;

  constructor(private readonly page: Page) {
    this.header = new Header(page);
    this.empty = page.getByTestId('portfolio-empty');
    this.totalUnrealized = page.getByTestId('total-unrealized');
    this.totalRealized = page.getByTestId('total-realized');
  }

  async goto(): Promise<void> {
    await this.page.goto('/portfolio.html');
  }

  row(symbol: string): Locator {
    return this.page.getByTestId(`position-row-${symbol}`);
  }

  cell(symbol: string, field: PositionField): Locator {
    return this.page.getByTestId(`position-${field}-${symbol}`);
  }
}
