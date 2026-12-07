import { expect, test } from '@playwright/test';

import { failOnConsoleErrors, openExplore, SKY_BACKGROUND, snapshot } from './support/explore.ts';

/**
 * Caricamento degli asset compressi (M1.6.1, ADR-0008): il modello di prova arriva come GLB
 * con geometria meshopt e texture KTX2/Basis, decodificata in un worker servito dal nostro
 * dominio. Ogni violazione della CSP compare come errore in console e fa fallire il test.
 */

failOnConsoleErrors();

test('the compressed test model loads through meshopt and the KTX2 worker, with no CSP violation', async ({
  page,
}) => {
  const requests: string[] = [];
  const workers: string[] = [];
  page.on('request', (request) => requests.push(new URL(request.url()).pathname));
  page.on('worker', (worker) => workers.push(worker.url()));

  await openExplore(page);

  expect(requests).toContain('/models/test-pillar.glb');
  expect(requests.some((path) => /^\/_astro\/basis_transcoder\.[\w-]+\.wasm$/.test(path))).toBe(
    true,
  );
  // Il decoder gira in un worker caricato da un file nostro, mai da un URL blob:.
  expect(workers.length).toBeGreaterThan(0);
  for (const url of workers) expect(url).toMatch(/\/_astro\/basis-worker\.[\w-]+\.js$/);

  const state = await snapshot(page);
  expect(state.cachedModels).toBe(1);
  // Sulla GPU: la texture KTX2 del pilastro, la piccola tabella (DFG LUT) che Three.js usa per
  // i materiali PBR e le due texture dello sfondo. La scena di prova non ha altre texture.
  expect(state.renderStats?.textures).toBe(2 + SKY_BACKGROUND.textures);
});

test('the decoder worker is served with its own CSP, limited to eval and without network', async ({
  page,
  request,
}) => {
  const workerUrl = new Promise<string>((resolve) => {
    page.on('worker', (worker) => {
      resolve(worker.url());
    });
  });
  await openExplore(page);

  const workerResponse = await request.get(await workerUrl);
  expect(workerResponse.headers()['content-security-policy']).toBe(
    "default-src 'none'; script-src 'unsafe-eval'",
  );
  expect(workerResponse.headers()['cache-control']).toContain('immutable');

  // La pagina invece non ammette né eval né worker da blob:.
  const pageCsp = (await request.get('/it/esplora/')).headers()['content-security-policy'] ?? '';
  expect(pageCsp).not.toMatch(/'unsafe-eval'/);
  expect(pageCsp).not.toContain('blob:');
});
