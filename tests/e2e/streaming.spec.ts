import { expect, test, type Page } from '@playwright/test';

import {
  ALL_ZONES,
  FAR_EAST_VIEW,
  failOnConsoleErrors,
  goTo,
  openExplore,
  snapshot,
  zoneLayers,
} from './support/explore.ts';

/**
 * Streaming delle zone nella pagina Esplora (M2.5): le zone lontane dalla camera escono di
 * scena e tornano quando ci si riavvicina; un caricamento che non serve più viene annullato.
 * Il ciclo ripetuto con il controllo della memoria GPU è in `memory.spec.ts`.
 */

failOnConsoleErrors();

const loadedZones = async (page: Page) => (await snapshot(page)).loadedZones;
const POPOLO_FILES = zoneLayers('piazza-del-popolo').length;
const ALL_FILES = ALL_ZONES.reduce((sum, zone) => sum + zoneLayers(zone).length, 0);

test('far zones leave the scene and come back when the camera returns', async ({ page }) => {
  await openExplore(page, '?test');
  expect(await loadedZones(page)).toEqual(ALL_ZONES);

  await goTo(page, FAR_EAST_VIEW);
  await expect.poll(() => loadedZones(page)).toEqual(['piazza-del-popolo']);
  const far = await snapshot(page);
  // Il motore si ferma a ciò che serve: in cache solo i file (layer) di Piazza del Popolo.
  expect(far.cachedModels).toBe(POPOLO_FILES);

  await page.getByRole('button', { name: 'Vista d’insieme' }).click();
  await expect.poll(() => loadedZones(page)).toEqual(ALL_ZONES);
  expect((await snapshot(page)).cachedModels).toBe(ALL_FILES);
});

test('a zone whose file is still downloading when the camera leaves is never shown (M2.5.2)', async ({
  page,
}) => {
  await openExplore(page, '?test');
  await goTo(page, FAR_EAST_VIEW);
  await expect.poll(() => loadedZones(page)).toEqual(['piazza-del-popolo']);

  // Il terreno del Corso resta "in viaggio" finché il test non lo lascia passare: la zona
  // aspetta tutti i suoi file (M3.6), quindi non entra in scena.
  const requested = Promise.withResolvers<undefined>();
  const release = Promise.withResolvers<undefined>();
  await page.route('**/world/terrain/corso-vittorio-emanuele.glb*', async (route) => {
    requested.resolve(undefined);
    await release.promise;
    await route.continue();
  });

  await page.getByRole('button', { name: 'Vista d’insieme' }).click();
  await requested.promise;
  await expect.poll(() => loadedZones(page)).toEqual(['piazza-del-popolo', 'piazza-san-paolo']);

  // Ci si allontana di nuovo prima che il file arrivi; poi lo si lascia arrivare.
  await goTo(page, FAR_EAST_VIEW);
  release.resolve(undefined);

  // Arrivati, i file del Corso tornano subito alla cache, che li libera: resta solo Piazza
  // del Popolo.
  await expect.poll(async () => (await snapshot(page)).cachedModels).toBe(POPOLO_FILES);
  expect(await loadedZones(page)).toEqual(['piazza-del-popolo']);
});
