import { expect, test } from '@playwright/test';

/**
 * Primo test di regressione visiva: serve a collaudare la catena (Docker, immagini di
 * riferimento, confronto). Le inquadrature della scena 3D arriveranno da M1.3.
 * Si esegue solo con `npm run test:visual` (vedi playwright.config.ts).
 */
for (const locale of ['it', 'en']) {
  test(`home page (${locale})`, async ({ page }) => {
    await page.goto(`/${locale}/`);
    await expect(page).toHaveScreenshot(`home-${locale}.png`, { fullPage: true });
  });
}
