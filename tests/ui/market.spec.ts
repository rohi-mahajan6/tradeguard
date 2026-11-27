import { expect, test } from '../fixtures/ui';
import { instruments } from '../test-data/instruments';

test.describe('market watch', { tag: ['@ui', '@market'] }, () => {
  test(
    'lists every symbol at its previous close in rupees',
    { tag: '@smoke' },
    async ({ hooks, marketPage }) => {
      await hooks.pauseFeed();
      await marketPage.goto();

      for (const i of instruments) {
        await expect(marketPage.ltp(i.symbol)).toHaveText((i.prevClose / 100).toFixed(2));
        await expect(marketPage.change(i.symbol)).toHaveText('0.00');
      }
    },
  );

  test(
    'a new price arrives over the WebSocket and updates the row',
    {
      tag: ['@critical', '@ws'],
    },
    async ({ hooks, marketPage }) => {
      await hooks.pauseFeed();
      await marketPage.goto();
      await expect(marketPage.feedStatus).toHaveText('Live');

      await hooks.setPrice('NOVX', 130000);

      await expect(marketPage.ltp('NOVX')).toHaveText('1300.00');
      await expect(marketPage.change('NOVX')).toHaveText('50.00');
      await expect(marketPage.changePct('NOVX')).toHaveText('4.00%');
      await expect(marketPage.change('NOVX')).toHaveClass(/\bup\b/);
    },
  );

  test('a fall below the previous close shows as a negative change', async ({
    hooks,
    marketPage,
  }) => {
    await hooks.pauseFeed();
    await marketPage.goto();
    await expect(marketPage.feedStatus).toHaveText('Live');

    await hooks.setPrice('SOLR', 7000);

    await expect(marketPage.ltp('SOLR')).toHaveText('70.00');
    await expect(marketPage.change('SOLR')).toHaveText('-2.90');
    await expect(marketPage.change('SOLR')).toHaveClass(/\bdown\b/);
  });

  test('the running feed keeps prices moving on screen', { tag: '@ws' }, async ({ marketPage }) => {
    await marketPage.goto();
    // Seq advances on every tick even when the price does not, so watch several symbols:
    // at least one of them moves within a few ticks.
    await expect
      .poll(
        async () => {
          const texts = await Promise.all(
            instruments.map((i) => marketPage.change(i.symbol).textContent()),
          );
          return texts.some((t) => t !== '0.00');
        },
        { message: 'some symbol should move off its previous close', timeout: 10_000 },
      )
      .toBe(true);
  });

  test('Trade picks the symbol in the order form', async ({ marketPage }) => {
    await marketPage.goto();
    await marketPage.trade('ZENT');
    await expect(marketPage.orderForm.symbol).toHaveValue('ZENT');
    await expect(marketPage.orderForm.qty).toBeFocused();
  });
});
