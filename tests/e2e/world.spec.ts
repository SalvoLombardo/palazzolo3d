import { expect, test } from '@playwright/test';

import { GROUND_CLEARANCE_M } from '../../src/engine/camera/CameraControlsSubsystem.ts';
import { placeholderGeometry } from '../../src/engine/procedural/placeholder.ts';
import {
  failOnConsoleErrors,
  goTo,
  openExplore,
  PLACES,
  RENDER_BUDGET,
  SKY_BACKGROUND,
  snapshot,
  WORLD_MANIFEST,
} from './support/explore.ts';

/**
 * Il terreno di Palazzolo nella pagina Esplora (M2.4.1): i GLB elencati nel manifest del mondo
 * arrivano dal nostro dominio, con l'impronta come chiave di cache, e finiscono tutti in scena;
 * la camera non scende mai sotto il suolo (M2.4.2).
 * Ogni violazione della CSP o errore di caricamento compare in console e fa fallire il test.
 */

failOnConsoleErrors();

const allLayers = WORLD_MANIFEST.zones.flatMap((zone) => Object.values(zone.layers));
/**
 * I segnaposto dei monumenti (M4.3), generati qui con lo stesso codice del motore: la
 * fondazione cambia le quote, non il numero dei triangoli.
 */
const monumentTriangles = PLACES.flatMap((place) =>
  place.monument === undefined
    ? []
    : [
        placeholderGeometry(place.monument.placeholder, { foundation: 1 }).getAttribute('position')
          .count / 3,
      ],
);
/** I punti di interesse di tutti i luoghi (M4.5): un marcatore ciascuno. */
const poiCount = PLACES.reduce((sum, place) => sum + place.pois.length, 0);

test('every layer of every zone is downloaded once and drawn (M3.6)', async ({ page }) => {
  const worldRequests: string[] = [];
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (url.pathname.startsWith('/world/')) worldRequests.push(url.pathname + url.search);
  });

  await openExplore(page, '?test');

  // Terreno, strade ed edifici di ogni zona, ciascuno con l'impronta come chiave di cache.
  expect(worldRequests.sort()).toEqual(
    allLayers.map((layer) => `/world/${layer.file}?v=${layer.sha256.slice(0, 16)}`).sort(),
  );
  const state = await snapshot(page);
  expect(state.cachedModels).toBe(allLayers.length);
  // Un GLB per layer con una sola mesh e un solo materiale: una draw call ciascuno, più una
  // per segnaposto e una per marcatore dei punti di interesse (M4.5: uno sprite è un
  // quadrato, due triangoli). I triangoli sono quelli del manifest (gonne del terreno e
  // fondazioni comprese) più quelli dei segnaposto e dei marcatori.
  expect(monumentTriangles).toHaveLength(2);
  expect(poiCount).toBe(6);
  expect(state.pois).toHaveLength(poiCount);
  expect(state.renderStats?.drawCalls).toBe(
    allLayers.length + monumentTriangles.length + poiCount + SKY_BACKGROUND.drawCalls,
  );
  expect(state.renderStats?.triangles).toBe(
    allLayers.reduce((sum, layer) => sum + layer.triangles, 0) +
      monumentTriangles.reduce((sum, count) => sum + count, 0) +
      2 * poiCount +
      SKY_BACKGROUND.triangles,
  );
});

test('the reference views stay within the rendering budget (M3.6)', async ({ page }) => {
  await openExplore(page, '?test');
  for (const name of ['Vista d’insieme', 'Verso il nord']) {
    await page.getByRole('button', { name }).click();
    // Si riapplica l'inquadratura raggiunta e si aspetta il frame successivo: i contatori
    // sono quelli di un frame disegnato da lì.
    const view = (await snapshot(page)).cameraView;
    if (view === undefined) throw new Error('No camera view');
    await goTo(page, view);
    const stats = (await snapshot(page)).renderStats;
    expect(stats?.drawCalls, name).toBeLessThanOrEqual(RENDER_BUDGET.maxDrawCalls);
    expect(stats?.triangles, name).toBeLessThanOrEqual(RENDER_BUDGET.maxTriangles);
  }
});

test('the north view looks from Piazza del Popolo towards Piazza San Paolo', async ({ page }) => {
  await openExplore(page, '?test');
  const overview = (await snapshot(page)).cameraView;

  await page.getByRole('button', { name: 'Verso il nord' }).click();

  const north = (await snapshot(page)).cameraView;
  expect(north?.target).not.toEqual(overview?.target);
  // Il bersaglio è a nord (z minore) della camera: si guarda verso −Z (ADR-0003).
  expect(north?.target[2]).toBeLessThan((north?.position[2] ?? 0) - 400);
});

test('extreme zoom: near the slopes the camera never goes below the ground (M2.4.2)', async ({
  page,
}) => {
  await openExplore(page, '?test');
  // Bersaglio su Piazza San Paolo; la piazza sale verso sud di una decina di metri. Due passi
  // indietro (S) portano il bersaglio, che resta alla sua quota, sul tratto in salita: il
  // terreno intorno è più alto di lui, ed è lì che una camera vicina finirebbe sotto il suolo.
  await page.getByRole('button', { name: 'Verso il nord' }).click();
  await page.locator('[data-viewer-scene]').focus();
  for (let step = 0; step < 2; step += 1) await page.keyboard.press('s');

  // Al minimo della distanza e al massimo dell'inclinazione, la camera è a pochi metri sopra
  // il bersaglio: girandogli attorno passa sopra i tratti di pendio più alti di lui.
  for (let step = 0; step < 25; step += 1) await page.keyboard.press('+');
  for (let step = 0; step < 15; step += 1) await page.keyboard.press('ArrowDown');

  const clearances: number[] = [];
  for (let step = 0; step < 45; step += 1) {
    await page.keyboard.press('ArrowLeft');
    // La correzione avviene nel frame successivo al tasto, prima del disegno: si legge dopo.
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
    );
    const state = await snapshot(page);
    const y = state.cameraView?.position[1];
    if (y === undefined || state.groundBelowCamera === undefined) continue;
    clearances.push(y - state.groundBelowCamera);
  }

  expect(clearances.length).toBeGreaterThan(30);
  expect(Math.min(...clearances)).toBeGreaterThanOrEqual(GROUND_CLEARANCE_M - 1e-3);
  // Il test deve davvero mettere alla prova il limite: in qualche punto la camera è stata
  // alzata esattamente fino al minimo consentito.
  expect(clearances.some((value) => Math.abs(value - GROUND_CLEARANCE_M) < 1e-3)).toBe(true);
});
