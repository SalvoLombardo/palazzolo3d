import { readdirSync, readFileSync } from 'node:fs';

import { expect, test, type ConsoleMessage, type Locator, type Page } from '@playwright/test';

import type { ExploreTestSnapshot } from '../../../src/app/explore/testProbe.ts';
import { parsePlace, type Place } from '../../../src/content/schema/place.ts';
import type { CameraView } from '../../../src/engine';

/**
 * Strumenti comuni ai test della pagina Esplora. File di supporto, non di test: Playwright
 * esegue solo i file `*.spec.ts`.
 */

/** Fa fallire ogni test del file se compare un errore in console (incluse le violazioni CSP). */
export function failOnConsoleErrors(): void {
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
}

/**
 * Simula un browser senza WebGL2: `getContext('webgl2')` restituisce null. Va chiamata prima
 * di `page.goto`, perché lo script iniziale gira prima di quelli della pagina.
 */
export async function simulateMissingWebGL2(page: Page): Promise<void> {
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
}

export const viewerCanvas = (page: Page): Locator => page.locator('canvas[data-viewer-canvas]');

/**
 * Query della scena di prova del motore (M2.4.1): geometria nota, per i test che collaudano
 * camera, asset compressi, memoria e pannello di debug indipendentemente dai dati del mondo.
 */
export const TEST_SCENE = '?test&scene=test';

/** Apre la pagina Esplora (di default sulla scena di prova) e attende il primo frame disegnato. */
export async function openExplore(page: Page, query = TEST_SCENE): Promise<void> {
  await page.goto(`/it/esplora/${query}`);
  await expect(viewerCanvas(page)).toHaveAttribute('data-ready', '');
}

/** Stato del motore letto dalla sonda di test (solo con `?test`). */
export async function snapshot(page: Page): Promise<ExploreTestSnapshot> {
  const result = await page.evaluate(() => window.__palazzolo3dTest?.snapshot());
  if (result === undefined) throw new Error('Test probe not installed (is ?test in the URL?)');
  return result;
}

/** Le zone del mondo vero, in ordine alfabetico come le riporta la sonda. */
export const ALL_ZONES = ['corso-vittorio-emanuele', 'piazza-del-popolo', 'piazza-san-paolo'];

interface ManifestLayer {
  readonly file: string;
  readonly sha256: string;
  readonly triangles: number;
}

/** Il manifest del mondo versionato: i test confrontano la scena con ciò che dichiara. */
export const WORLD_MANIFEST = JSON.parse(
  readFileSync(new URL('../../../public/world/manifest.json', import.meta.url), 'utf8'),
) as { zones: { id: string; layers: Record<string, ManifestLayer> }[] };

/** I file (layer) di una zona del manifest: terreno, strade, edifici. */
export function zoneLayers(zoneId: string): ManifestLayer[] {
  const zone = WORLD_MANIFEST.zones.find((candidate) => candidate.id === zoneId);
  if (zone === undefined) throw new Error(`No zone ${zoneId} in the manifest`);
  return Object.values(zone.layers);
}

/** I luoghi dei contenuti (M4.2), letti dal disco e convalidati come in build. */
export const PLACES: readonly Place[] = readdirSync(
  new URL('../../../content/places/', import.meta.url),
).map((slug) =>
  parsePlace(
    JSON.parse(
      readFileSync(new URL(`../../../content/places/${slug}/place.json`, import.meta.url), 'utf8'),
    ) as unknown,
  ),
);

/**
 * I monumenti di una zona (M4.3): ognuno è una geometria e una draw call in più quando la
 * zona è in scena.
 */
export function zoneMonuments(zoneId: string): NonNullable<Place['monument']>[] {
  return PLACES.flatMap((place) =>
    place.zone === zoneId && place.monument !== undefined ? [place.monument] : [],
  );
}

/**
 * Budget di rendering del tier medio per frame (docs/performance.md, "Budget di rendering"):
 * verificati alle inquadrature di riferimento con `renderer.info.render` (M3.6).
 */
export const RENDER_BUDGET = { maxDrawCalls: 100, maxTriangles: 300_000 } as const;

/**
 * Il punto più lontano che la navigazione consente: bersaglio al margine est (415 m dal
 * centro, limite 420), camera altri 1196 m più a est (limite 1200), a 79° dalla verticale.
 * Da qui il Corso e Piazza San Paolo sono a più di 1300 m (raggio di scaricamento) e
 * vengono scaricati; Piazza del Popolo, a 1280 m, resta nella fascia d'isteresi.
 */
export const FAR_EAST_VIEW: CameraView = { position: [1360, 238, -128], target: [186, 10, -128] };

/**
 * Lo sfondo a gradiente (M5.2): Three.js lo disegna su un cubo attorno alla camera, una draw
 * call con 12 triangoli, e usa due texture, quella del cielo e la cube map che ne ricava.
 */
export const SKY_BACKGROUND = { drawCalls: 1, triangles: 12, textures: 2 } as const;

/** Porta la camera su un'inquadratura qualunque, con i limiti della navigazione. */
export async function goTo(page: Page, view: CameraView): Promise<void> {
  await page.evaluate((target) => window.__palazzolo3dTest?.goTo(target), view);
}

/** Geometria dell'inquadratura: distanza camera–bersaglio, inclinazione, bersaglio. */
export interface Orbit {
  readonly distance: number;
  /** Angolo dalla verticale, in gradi (0 = dall'alto, 90 = all'orizzonte). */
  readonly polarDeg: number;
  readonly targetDistanceFromOrigin: number;
  readonly position: readonly [number, number, number];
  readonly target: readonly [number, number, number];
}

export async function orbit(page: Page): Promise<Orbit> {
  const view = (await snapshot(page)).cameraView;
  if (view === undefined) throw new Error('Camera navigation not configured');
  const offset = view.position.map((value, index) => value - (view.target[index] ?? 0));
  const [dx = 0, dy = 0, dz = 0] = offset;
  const distance = Math.hypot(dx, dy, dz);
  return {
    distance,
    polarDeg: (Math.acos(dy / distance) * 180) / Math.PI,
    targetDistanceFromOrigin: Math.hypot(...view.target),
    position: view.position,
    target: view.target,
  };
}

/** Centro del canvas in coordinate della pagina. */
export async function canvasCenter(page: Page): Promise<{ x: number; y: number }> {
  const box = await viewerCanvas(page).boundingBox();
  if (box === null) throw new Error('Canvas not visible');
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}
