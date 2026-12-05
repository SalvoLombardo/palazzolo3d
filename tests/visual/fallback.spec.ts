import { expect, test } from '@playwright/test';

import { simulateMissingWebGL2 } from '../e2e/support/explore.ts';

/**
 * Regressione visiva della schermata di caricamento e del fallback senza WebGL2 (M1.8):
 * schermate che compaiono di rado durante lo sviluppo, quindi facili da rompere senza
 * accorgersene con una modifica al CSS.
 */

test('loading screen while the engine downloads', async ({ page }) => {
  // Il download del motore resta fermo finché lo scatto non è fatto: la schermata è stabile.
  const { promise, resolve } = Promise.withResolvers<undefined>();
  await page.route('**/_astro/viewer.*.js', async (route) => {
    await promise;
    await route.continue();
  });
  await page.goto('/it/esplora/');
  const viewer = page.locator('[data-viewer]');
  await expect(page.locator('[data-viewer-message="loading"]')).toBeVisible();

  await expect(viewer).toHaveScreenshot('explore-loading.png');
  resolve(undefined);
});

test('explore page without WebGL2', async ({ page }) => {
  await simulateMissingWebGL2(page);
  await page.goto('/it/esplora/');
  await expect(page.locator('[data-viewer]')).toHaveAttribute('data-state', 'unsupported');

  await expect(page).toHaveScreenshot('explore-unsupported.png', { fullPage: true });
});
