import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

import { expect, test, type Page } from '@playwright/test';

import { failOnConsoleErrors, openExplore, snapshot } from './support/explore.ts';

/**
 * Modelli dei monumenti (M4.4, ADR-0019): un monumento con il suo GLB in `public/models/`
 * mostra il modello, uno senza resta il segnaposto procedurale. Il viewer sa dal manifest
 * generato in build quali modelli esistono: non chiede mai un file che non c'è, quindi
 * nessun 404 (che comparirebbe in console e farebbe fallire il test).
 */

failOnConsoleErrors();

/** Le richieste di modelli 3D della pagina, con la query (l'impronta del file). */
function recordModelRequests(page: Page): string[] {
  const requests: string[] = [];
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (url.pathname.startsWith('/models/')) requests.push(url.pathname + url.search);
  });
  return requests;
}

test('the test scene shows the model of a monument that has one and the placeholder of one that has not', async ({
  page,
}) => {
  const requests = recordModelRequests(page);
  await openExplore(page);

  // Il pilastro di prova è il GLB del monumento `test-pillar`; l'impronta è nell'URL.
  const pillar = readFileSync(new URL('../../public/models/test-pillar.glb', import.meta.url));
  const sha256 = createHash('sha256').update(pillar).digest('hex');
  expect(requests).toEqual([`/models/test-pillar.glb?v=${sha256.slice(0, 16)}`]);
  // `data-ready` arriva quando il modello ha già preso il posto del segnaposto.
  expect((await snapshot(page)).monuments).toEqual([
    { id: 'test-chapel', showing: 'placeholder' },
    { id: 'test-pillar', showing: 'model' },
  ]);
});

test('the real world asks for no model while none of its monuments has one', async ({ page }) => {
  const requests = recordModelRequests(page);
  await openExplore(page, '?test');

  expect(requests).toEqual([]);
  expect((await snapshot(page)).monuments).toEqual([
    { id: 'san-paolo', showing: 'placeholder' },
    { id: 'san-sebastiano', showing: 'placeholder' },
  ]);
});
