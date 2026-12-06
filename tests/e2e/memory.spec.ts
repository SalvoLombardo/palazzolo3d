import { expect, test } from '@playwright/test';

import type { ModelCycleResult } from '../../src/app/explore/testProbe.ts';
import {
  ALL_ZONES,
  FAR_EAST_VIEW,
  failOnConsoleErrors,
  goTo,
  openExplore,
  snapshot,
  zoneLayers,
  zoneMonuments,
} from './support/explore.ts';

/**
 * Test di memoria (M1.6.3, docs/testing.md): caricare e scaricare un modello deve riportare
 * la memoria della GPU esattamente al valore di partenza. Una perdita qui (una geometria o
 * una texture non liberata) crescerebbe a ogni luogo visitato fino a far chiudere la scheda,
 * soprattutto sui telefoni.
 *
 * I contatori sono quelli del renderer (`renderer.info.memory`): quante geometrie e texture
 * sono caricate sulla GPU in questo momento.
 */

failOnConsoleErrors();

/** URL diverso da quello della scena (`?memory`): ogni ciclo scarica e libera un modello vero. */
const MODEL_URL = '/models/test-pillar.glb?memory';
const CYCLES = 10;

test('loading and releasing a model 10 times brings GPU memory back to its initial value', async ({
  page,
}) => {
  await openExplore(page);
  const initial = await snapshot(page);
  const baseline = initial.renderStats;
  expect(baseline).toBeDefined();

  for (let cycle = 1; cycle <= CYCLES; cycle += 1) {
    const result = await page.evaluate(
      (url): Promise<ModelCycleResult> | undefined => window.__palazzolo3dTest?.cycleModel(url),
      MODEL_URL,
    );
    // Con il modello in scena: una geometria e una texture in più (il controllo che il test
    // misuri davvero qualcosa)…
    expect(result?.loaded?.geometries, `cycle ${String(cycle)}`).toBe(
      (baseline?.geometries ?? 0) + 1,
    );
    expect(result?.loaded?.textures, `cycle ${String(cycle)}`).toBe((baseline?.textures ?? 0) + 1);
    // …e dopo averlo restituito, di nuovo i valori iniziali.
    expect(result?.released?.geometries, `cycle ${String(cycle)}`).toBe(baseline?.geometries);
    expect(result?.released?.textures, `cycle ${String(cycle)}`).toBe(baseline?.textures);
  }

  // In cache resta solo il modello della scena.
  expect((await snapshot(page)).cachedModels).toBe(initial.cachedModels);
});

/** Le geometrie delle zone lontane: un GLB per layer e un segnaposto per monumento (M4.3). */
const FAR_GEOMETRIES = ['corso-vittorio-emanuele', 'piazza-san-paolo'].reduce(
  (total, zone) => total + zoneLayers(zone).length + zoneMonuments(zone).length,
  0,
);

test('moving back and forth between near and far zones 10 times leaks no GPU memory (M2.5.2)', async ({
  page,
}) => {
  // Il mondo vero: le zone entrano ed escono di scena con lo streaming.
  await openExplore(page, '?test');
  const initial = await snapshot(page);
  const baseline = initial.renderStats;
  expect(initial.loadedZones).toEqual(ALL_ZONES);

  for (let cycle = 1; cycle <= CYCLES; cycle += 1) {
    const label = `cycle ${String(cycle)}`;
    await goTo(page, FAR_EAST_VIEW);
    await expect.poll(async () => (await snapshot(page)).loadedZones, label).toHaveLength(1);
    // Lontano: il Corso e Piazza San Paolo scaricati, con tutti i loro layer (un GLB con una
    // geometria ciascuno: terreno, strade, edifici) e i segnaposto liberati dalla GPU.
    expect((await snapshot(page)).renderStats?.geometries, label).toBe(
      (baseline?.geometries ?? 0) - FAR_GEOMETRIES,
    );

    await page.getByRole('button', { name: 'Vista d’insieme' }).click();
    await expect
      .poll(async () => (await snapshot(page)).renderStats?.geometries, label)
      .toBe(baseline?.geometries);
  }

  const final = await snapshot(page);
  expect(final.loadedZones).toEqual(ALL_ZONES);
  expect(final.cachedModels).toBe(initial.cachedModels);
  expect(final.renderStats?.textures).toBe(baseline?.textures);
});
