import { readdirSync, readFileSync } from 'node:fs';

import { expect, test, type Page } from '@playwright/test';

import { parsePlace } from '../../src/content/schema/place.ts';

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
/**
 * I pulsanti delle inquadrature e l'attribuzione dei dati stanno sopra il canvas e uno
 * screenshot dell'area li includerebbe, con testi diversi per lingua. Prima dello scatto il
 * test li nasconde impostando `element.style` (CSSOM): l'opzione `style` di Playwright
 * inietterebbe un `<style>`, che la CSP della pagina (`style-src 'self'`) giustamente
 * blocca. L'immagine resta quella della sola scena, uguale in ogni lingua; i pulsanti e
 * l'attribuzione li verificano gli e2e (camera.spec.ts, explore.spec.ts).
 */
async function hideOverlays(page: Page): Promise<void> {
  for (const overlay of await page.locator('.viewer-toolbar, .viewer-attribution').all()) {
    await overlay.evaluate((element: HTMLElement) => {
      element.style.visibility = 'hidden';
    });
  }
}

for (const [locale, path] of [
  ['it', '/it/esplora/?test&scene=test'],
  ['en', '/en/explore/?test&scene=test'],
] as const) {
  test(`explore test scene (${locale})`, async ({ page }) => {
    await page.goto(path);
    const canvas = page.locator('canvas[data-viewer-canvas]');
    await expect(canvas).toHaveAttribute('data-ready', '');

    // Le due lingue mostrano la stessa scena: stessa immagine di riferimento.
    await hideOverlays(page);
    await expect(canvas).toHaveScreenshot('explore-test-scene.png');
  });
}

test('explore test scene, north bookmark', async ({ page }) => {
  await page.goto('/it/esplora/?test&scene=test');
  const canvas = page.locator('canvas[data-viewer-canvas]');
  await expect(canvas).toHaveAttribute('data-ready', '');

  // In modalità test il salto è istantaneo; si attende comunque il frame successivo al clic,
  // perché il motore ridisegna al prossimo `requestAnimationFrame`.
  await page.getByRole('button', { name: 'Verso il nord' }).click();
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  );
  await hideOverlays(page);
  await expect(canvas).toHaveScreenshot('explore-test-scene-north.png');
});

/**
 * Il terreno di Palazzolo (M2.4.1). La vista d'insieme guarda le tre zone dall'alto: un
 * terreno ruotato, specchiato o fuori posto cambierebbe l'immagine. Nella vista verso il
 * nord Piazza San Paolo deve stare al centro, lontana, oltre Piazza del Popolo.
 */
test('explore world, overview from above', async ({ page }) => {
  await page.goto('/it/esplora/?test');
  const canvas = page.locator('canvas[data-viewer-canvas]');
  await expect(canvas).toHaveAttribute('data-ready', '');

  await hideOverlays(page);
  // L'unica vista con una tolleranza (M5.2). Da 900 m gli edifici del Corso sono pochi pixel, e
  // SwiftShader a volte copre o no un pixel sul loro bordo: misurato su 110 esecuzioni, in un
  // terzo dei casi da 5 a 84 pixel diversi, sparsi sugli spigoli (già così prima di M5.2; lo
  // nascondeva la soglia di colore predefinita). Le altre viste, 220 esecuzioni, sono sempre
  // identiche. 150 pixel restano sotto i 341 che cambiano spostando di 1 m un solido della
  // scena di prova (taratura di M1.3.3), e un cambio di luce o di colore ne cambia centinaia
  // di migliaia.
  await expect(canvas).toHaveScreenshot('explore-world-overview.png', { maxDiffPixels: 150 });
});

test('explore world, north bookmark', async ({ page }) => {
  await page.goto('/it/esplora/?test');
  const canvas = page.locator('canvas[data-viewer-canvas]');
  await expect(canvas).toHaveAttribute('data-ready', '');

  await page.getByRole('button', { name: 'Verso il nord' }).click();
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  );
  await hideOverlays(page);
  await expect(canvas).toHaveScreenshot('explore-world-north.png');
});

/**
 * Le inquadrature dei luoghi marcate `visualTest` nei contenuti (M4.3): un'immagine per
 * ciascuna, con il segnaposto del monumento al centro. Il test nasce dai dati: un luogo nuovo
 * con un'inquadratura `visualTest` ha il suo test senza toccare questo file (serve solo
 * l'immagine di riferimento, generata in Docker).
 */
const PLACES_DIR = new URL('../../content/places/', import.meta.url);
const placeViews = readdirSync(PLACES_DIR).flatMap((slug) => {
  const place = parsePlace(
    JSON.parse(readFileSync(new URL(`${slug}/place.json`, PLACES_DIR), 'utf8')) as unknown,
  );
  return place.bookmarks
    .filter((bookmark) => bookmark.visualTest === true)
    .map((bookmark) => ({ name: `place-${place.slug}-${bookmark.id}`, bookmark }));
});

for (const { name, bookmark } of placeViews) {
  test(`explore world, ${name}`, async ({ page }) => {
    await page.goto('/it/esplora/?test');
    const canvas = page.locator('canvas[data-viewer-canvas]');
    await expect(canvas).toHaveAttribute('data-ready', '');

    // `goTo` della sonda di test sposta la camera e attende il frame disegnato.
    const { position, target } = bookmark;
    await page.evaluate((view) => window.__palazzolo3dTest?.goTo(view), { position, target });
    await hideOverlays(page);
    await expect(canvas).toHaveScreenshot(`${name}.png`);
  });
}
