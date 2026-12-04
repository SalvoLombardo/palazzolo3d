import { expect, test } from '@playwright/test';

/**
 * Regressione visiva della scena 3D (docs/testing.md §3).
 *
 * `?test` attiva la modalità deterministica: tempo congelato e pixel ratio 1. Nel
 * container Docker Chromium disegna WebGL con SwiftShader, un rasterizzatore software:
 * niente GPU, quindi gli stessi pixel su ogni macchina (Mac di sviluppo e runner della CI).
 * Si attende `data-ready`, che il viewer imposta dopo il primo frame disegnato.
 *
 * Si fotografa solo il canvas: il resto della pagina ha già il suo test (home.spec.ts) e
 * la scena non deve fallire per una modifica al testo intorno.
 */
for (const [locale, path] of [
  ['it', '/it/esplora/?test'],
  ['en', '/en/explore/?test'],
] as const) {
  test(`explore test scene (${locale})`, async ({ page }) => {
    await page.goto(path);
    const canvas = page.locator('canvas[data-viewer-canvas]');
    await expect(canvas).toHaveAttribute('data-ready', '');

    // Le due lingue mostrano la stessa scena: stessa immagine di riferimento.
    await expect(canvas).toHaveScreenshot('explore-test-scene.png');
  });
}
