import type { Locator, Page } from '@playwright/test';

export class Header {
  readonly username: Locator;
  readonly fundsAvailable: Locator;
  readonly fundsBlocked: Locator;
  readonly logoutButton: Locator;

  constructor(private readonly page: Page) {
    this.username = page.getByTestId('header-username');
    this.fundsAvailable = page.getByTestId('funds-available');
    this.fundsBlocked = page.getByTestId('funds-blocked');
    this.logoutButton = page.getByTestId('logout-button');
  }

  async goTo(section: 'market' | 'orders' | 'portfolio'): Promise<void> {
    await this.page.getByTestId(`nav-${section}`).click();
  }
}
