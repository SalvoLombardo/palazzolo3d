import { readFileSync } from 'node:fs';

import { expect, test } from '@playwright/test';

import { GROUND_CLEARANCE_M } from '../../src/engine/camera/CameraControlsSubsystem.ts';
import { failOnConsoleErrors, openExplore, snapshot } from './support/explore.ts';

/**
 * Il terreno di Palazzolo nella pagina Esplora (M2.4.1): i GLB elencati nel manifest del mondo
 * arrivano dal nostro dominio, con l'impronta come chiave di cache, e finiscono tutti in scena;
 * la camera non scende mai sotto il suolo (M2.4.2).
 * Ogni violazione della CSP o errore di caricamento compare in console e fa fallire il test.
 */

failOnConsoleErrors();

interface ManifestZone {
  readonly id: string;
  readonly layers: { readonly terrain: { file: string; sha256: string; triangles: number } };
}
const manifest = JSON.parse(
  readFileSync(new URL('../../public/world/manifest.json', import.meta.url), 'utf8'),
) as { zones: ManifestZone[] };

test('the terrain of every zone is downloaded once and drawn', async ({ page }) => {
  const terrainRequests: string[] = [];
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (url.pathname.startsWith('/world/')) terrainRequests.push(url.pathname + url.search);
  });

  await openExplore(page, '?test');

  expect(terrainRequests.sort()).toEqual(
    manifest.zones
      .map(({ layers: { terrain } }) => `/world/${terrain.file}?v=${terrain.sha256.slice(0, 16)}`)
      .sort(),
  );
  const state = await snapshot(page);
  expect(state.cachedModels).toBe(manifest.zones.length);
  // Una mesh per zona, quindi una draw call ciascuna; i triangoli sono quelli del manifest
  // (gonne comprese: stanno sotto il bordo ma vengono comunque disegnate).
  expect(state.renderStats?.drawCalls).toBe(manifest.zones.length);
  expect(state.renderStats?.triangles).toBe(
    manifest.zones.reduce((sum, zone) => sum + zone.layers.terrain.triangles, 0),
  );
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
