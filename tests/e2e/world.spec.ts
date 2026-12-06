import { readFileSync } from 'node:fs';

import { expect, test } from '@playwright/test';

import { failOnConsoleErrors, openExplore, snapshot } from './support/explore.ts';

/**
 * Il terreno di Palazzolo nella pagina Esplora (M2.4.1): i GLB elencati nel manifest del mondo
 * arrivano dal nostro dominio, con l'impronta come chiave di cache, e finiscono tutti in scena.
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
