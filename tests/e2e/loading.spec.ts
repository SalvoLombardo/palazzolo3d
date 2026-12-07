import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

import { failOnConsoleErrors, simulateMissingWebGL2 } from './support/explore.ts';

/**
 * Schermata di caricamento e fallback della pagina Esplora (M1.8): progresso visibile e
 * annunciato, nessun vicolo cieco senza WebGL2 o senza JavaScript.
 */

failOnConsoleErrors();

const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

const viewer = (page: Page) => page.locator('[data-viewer]');
const status = (page: Page) => page.locator('[data-viewer-status]');
const loading = (page: Page) => page.locator('[data-viewer-message="loading"]');
const progress = (page: Page) => page.locator('[data-loading-progress]');
const currentStep = (page: Page) => page.locator('[data-loading-step][aria-current="step"]');

/**
 * Trattiene le richieste che corrispondono a `pattern` finché il test non chiama la funzione
 * restituita: così il caricamento resta fermo al passo da verificare, senza dipendere dalla
 * velocità della macchina.
 */
async function holdRequests(page: Page, pattern: string): Promise<() => void> {
  const { promise, resolve } = Promise.withResolvers<undefined>();
  await page.route(pattern, async (route) => {
    await promise;
    await route.continue();
  });
  return () => {
    resolve(undefined);
  };
}

test('the loading screen shows and announces each step, then the scene being ready', async ({
  page,
}) => {
  const releaseEngine = await holdRequests(page, '**/_astro/viewer.*.js');
  const releaseTerrain = await holdRequests(page, '**/world/terrain/**');
  await page.goto('/it/esplora/');

  // Passo 1: download del motore. Barra vuota, passo marcato, testo nella regione di stato.
  await expect(loading(page)).toBeVisible();
  await expect(currentStep(page)).toHaveText('Passo 1 di 2: download del motore 3D');
  await expect(progress(page)).toHaveAttribute('value', '0');
  await expect(progress(page)).toHaveAccessibleName('Caricamento della scena 3D…');
  await expect(status(page)).toHaveText('Passo 1 di 2: download del motore 3D');
  await expect(status(page)).toHaveRole('status');

  // Passo 2: motore arrivato, il terreno è ancora in viaggio.
  releaseEngine();
  await expect(currentStep(page)).toHaveText(
    'Passo 2 di 2: avvio della scena e caricamento dei modelli',
  );
  await expect(progress(page)).toHaveAttribute('value', '1');
  await expect(status(page)).toHaveText(
    'Passo 2 di 2: avvio della scena e caricamento dei modelli',
  );
  await expect(viewer(page)).toHaveAttribute('data-state', 'loading');

  releaseTerrain();
  await expect(viewer(page)).toHaveAttribute('data-state', 'ready');
  await expect(loading(page)).toBeHidden();
  await expect(status(page)).toHaveText('La scena 3D è pronta.');
});

test('the loading screen has no detectable WCAG A/AA violations', async ({ page }) => {
  const release = await holdRequests(page, '**/_astro/viewer.*.js');
  await page.goto('/en/explore/');
  await expect(loading(page)).toBeVisible();
  await expect(status(page)).toHaveText('Step 1 of 2: downloading the 3D engine');

  const results = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze();
  expect(results.violations.map((violation) => violation.id)).toEqual([]);
  release();
  await expect(viewer(page)).toHaveAttribute('data-state', 'ready');
});

test('the text version is one click away even when the scene works', async ({ page }) => {
  await page.goto('/it/esplora/');
  await expect(viewer(page)).toHaveAttribute('data-state', 'ready');

  await page.getByRole('link', { name: 'Leggi la versione testuale' }).click();
  await expect(page).toHaveURL(/#explore-text$/);
  await expect(page.getByRole('heading', { name: 'Versione testuale' })).toBeInViewport();
});

test.describe('without WebGL2', () => {
  test.beforeEach(async ({ page }) => {
    await simulateMissingWebGL2(page);
  });

  test('the page explains why, announces it and leads to the text version', async ({ page }) => {
    await page.goto('/it/esplora/');
    await expect(viewer(page)).toHaveAttribute('data-state', 'unsupported');

    const message = page.locator('[data-viewer-message="unsupported"]');
    await expect(status(page)).toContainText('serve WebGL2');
    // Il riquadro della scena si riduce al messaggio: nessun rettangolo vuoto sopra il testo.
    await expect(page.locator('[data-viewer-scene]')).toBeHidden();
    expect((await viewer(page).boundingBox())?.height).toBeLessThan(200);
    // Senza scena le istruzioni per muoversi non servono; i due link restano separati.
    await expect(page.locator('#explore-hint')).toBeHidden();
    // Né il percorso di visita (M4.5): i suoi pulsanti muovono una scena che non c'è.
    await expect(page.locator('[data-tour]')).toBeHidden();
    await expect(message).toContainText('Leggi la versione testuale · Torna alla home');

    await message.getByRole('link', { name: 'Leggi la versione testuale' }).click();
    await expect(page.getByRole('heading', { name: 'Versione testuale' })).toBeInViewport();
    const textVersion = page.locator('#explore-text');
    await expect(textVersion).toContainText('Piazza San Paolo');
    await expect(textVersion.getByRole('link', { name: 'Torna alla home' })).toHaveAttribute(
      'href',
      '/it/',
    );
  });

  test('the fallback has no detectable WCAG A/AA violations', async ({ page }) => {
    await page.goto('/en/explore/');
    await expect(viewer(page)).toHaveAttribute('data-state', 'unsupported');

    const results = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze();
    expect(results.violations.map((violation) => violation.id)).toEqual([]);
  });
});

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('the page still offers the text version and downloads no script', async ({ page }) => {
    const scripts: string[] = [];
    page.on('request', (request) => {
      if (request.resourceType() === 'script') scripts.push(request.url());
    });
    await page.goto('/it/esplora/');

    // Il messaggio di `<noscript>` compare e porta alla versione testuale. Si cerca per ruolo:
    // il motore di ricerca per testo di Playwright (`getByText`) ignora il contenuto di
    // `<noscript>`, come quello di `<script>` e `<style>`.
    const noscriptLink = page
      .locator('noscript')
      .getByRole('link', { name: 'Leggi la versione testuale' });
    await expect(noscriptLink).toBeVisible();
    await expect(page.locator('[data-tour]')).toBeHidden();
    await noscriptLink.click();
    await expect(page.getByRole('heading', { name: 'Versione testuale' })).toBeInViewport();
    await expect(page.locator('#explore-text')).toContainText('Piazza San Paolo');
    expect(scripts).toEqual([]);
  });
});
