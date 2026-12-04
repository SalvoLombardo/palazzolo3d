import { expect, test, type ConsoleMessage, type Page } from '@playwright/test';

import type { ExploreTestSnapshot } from '../../src/app/explore/testProbe.ts';

/**
 * Pagina Esplora: il motore 3D viene scaricato solo qui, disegna la scena e segue le
 * dimensioni del canvas (docs/testing.md §2). Come negli smoke test, qualunque errore in
 * console (incluse le violazioni della CSP) fa fallire il test.
 */

let consoleErrors: string[] = [];

test.beforeEach(({ page }) => {
  consoleErrors = [];
  page.on('console', (message: ConsoleMessage) => {
    if (message.type() === 'error') consoleErrors.push(message.text());
  });
  page.on('pageerror', (error) => consoleErrors.push(error.message));
});

test.afterEach(() => {
  expect(consoleErrors, 'console errors').toEqual([]);
});

const canvas = (page: Page) => page.locator('canvas[data-viewer-canvas]');

async function snapshot(page: Page): Promise<ExploreTestSnapshot> {
  const result = await page.evaluate(() => window.__palazzolo3dTest?.snapshot());
  if (result === undefined) throw new Error('Test probe not installed (is ?test in the URL?)');
  return result;
}

/** Richieste di file JavaScript fatte dalla pagina. */
function trackScripts(page: Page): string[] {
  const scripts: string[] = [];
  page.on('request', (request) => {
    if (request.resourceType() === 'script') scripts.push(new URL(request.url()).pathname);
  });
  return scripts;
}

test('the home page downloads no JavaScript at all', async ({ page }) => {
  const scripts = trackScripts(page);
  await page.goto('/it/');
  await page.waitForLoadState('networkidle');
  expect(scripts).toEqual([]);
});

for (const [path, title] of [
  ['/it/esplora/', 'Esplora in 3D'],
  ['/en/explore/', 'Explore in 3D'],
] as const) {
  test(`${path} starts the 3D engine and marks the canvas as ready`, async ({ page }) => {
    const scripts = trackScripts(page);
    await page.goto(path);

    await expect(page.getByRole('heading', { level: 1 })).toHaveText(title);
    await expect(canvas(page)).toHaveAttribute('data-ready', '');
    await expect(page.locator('[data-viewer]')).toHaveAttribute('data-state', 'ready');
    await expect(page.locator('[data-viewer-message]:visible')).toHaveCount(0);
    // Il guscio della pagina e, dopo, il chunk del motore (import dinamico). Senza `?test`
    // la sonda dei test non viene né scaricata né installata.
    expect(scripts.length).toBeGreaterThanOrEqual(2);
    expect(scripts.some((script) => script.includes('testProbe'))).toBe(false);
    expect(await page.evaluate(() => '__palazzolo3dTest' in window)).toBe(false);
  });
}

test('the home links to the explore page in the same language', async ({ page }) => {
  await page.goto('/en/');
  await page.getByRole('link', { name: 'Try the 3D preview' }).click();
  await expect(page).toHaveURL(/\/en\/explore\/$/);
});

test('the canvas uses the real device pixel ratio, capped by the quality tier', async ({
  page,
}) => {
  await page.goto('/it/esplora/');
  await expect(canvas(page)).toHaveAttribute('data-ready', '');

  // Livello "medio": pixel ratio al massimo 1,5 (desktop: 1; Pixel 7 emulato: 2,625 → 1,5).
  const sizes = await canvas(page).evaluate((element: HTMLCanvasElement) => ({
    cssWidth: element.getBoundingClientRect().width,
    cssHeight: element.getBoundingClientRect().height,
    width: element.width,
    height: element.height,
    dpr: window.devicePixelRatio,
  }));
  const ratio = Math.min(sizes.dpr, 1.5);
  expect(sizes.width).toBe(Math.floor(sizes.cssWidth * ratio));
  expect(sizes.height).toBe(Math.floor(sizes.cssHeight * ratio));
});

test('resizing the viewport resizes the canvas and updates the camera aspect', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.goto('/it/esplora/?test');
  await expect(canvas(page)).toHaveAttribute('data-ready', '');
  const before = await snapshot(page);

  await page.setViewportSize({ width: 600, height: 900 });

  // Il ResizeObserver notifica in modo asincrono: si attende che il motore se ne accorga.
  await expect
    .poll(async () => (await snapshot(page)).viewport?.width)
    .not.toBe(before.viewport?.width);
  const after = await snapshot(page);
  const box = await canvas(page).boundingBox();

  // Modalità test: pixel ratio 1, quindi pixel interni = pixel CSS (arrotondati per difetto).
  expect(after.viewport?.width).toBeCloseTo(box?.width ?? 0, 0);
  expect(after.canvasWidth).toBe(Math.floor(after.viewport?.width ?? 0));
  expect(after.canvasHeight).toBe(Math.floor(after.viewport?.height ?? 0));
  expect(after.cameraAspect).toBeCloseTo((box?.width ?? 0) / (box?.height ?? 1), 3);
  expect(after.cameraAspect).not.toBeCloseTo(before.cameraAspect, 3);
});

test('without WebGL2 the page explains why and downloads no engine', async ({ page }) => {
  // Simula un browser senza WebGL2: `getContext('webgl2')` restituisce null.
  await page.addInitScript(() => {
    // eslint-disable-next-line @typescript-eslint/unbound-method -- richiamato con .call(this)
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (
      this: HTMLCanvasElement,
      type: string,
      ...rest: unknown[]
    ) {
      if (type === 'webgl2') return null;
      return (original as (...args: unknown[]) => RenderingContext | null).call(
        this,
        type,
        ...rest,
      );
    } as typeof HTMLCanvasElement.prototype.getContext;
  });
  const scripts = trackScripts(page);
  await page.goto('/it/esplora/');

  await expect(page.locator('[data-viewer]')).toHaveAttribute('data-state', 'unsupported');
  await expect(page.getByText('serve WebGL2')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Torna alla home' })).toBeVisible();
  await page.waitForLoadState('networkidle');
  expect(scripts).toHaveLength(1);
});

test('leaving the page releases the engine; coming back from the bfcache restarts it', async ({
  page,
}) => {
  await page.goto('/it/esplora/?test');
  await expect(canvas(page)).toHaveAttribute('data-ready', '');

  // Simula l'ingresso e l'uscita dalla cache avanti/indietro del browser.
  await page.evaluate(() =>
    window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true })),
  );
  await expect(canvas(page)).not.toHaveAttribute('data-ready');
  expect(await page.evaluate(() => window.__palazzolo3dTest)).toBeUndefined();

  await page.evaluate(() =>
    window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })),
  );
  await expect(canvas(page)).toHaveAttribute('data-ready', '');
  expect((await snapshot(page)).viewport).toBeDefined();
});
