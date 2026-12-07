import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

import { failOnConsoleErrors, openExplore, snapshot, viewerCanvas } from './support/explore.ts';

/**
 * Punti di interesse e percorso di visita (M4.5, ADR-0020): un tocco sul marcatore nella
 * scena, un pulsante dell'elenco e i tasti `[` `]` portano allo stesso stato, che l'elenco
 * mostra (`aria-current`, `aria-pressed`) e la regione di stato annuncia.
 *
 * Mondo vero (`?test` senza `scene=test`): i POI sono quelli dei contenuti. Con
 * `prefers-reduced-motion` la camera salta all'inquadratura invece di volare: lo stato si
 * legge subito, senza aspettare la fine di un'animazione.
 */

failOnConsoleErrors();

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openExplore(page, '?test');
});

const tour = (page: Page) => page.getByRole('region', { name: 'Percorso di visita' });
const status = (page: Page) => page.locator('[data-viewer-status]');

/**
 * Un marcatore visibile e cliccabile: dentro il canvas, non coperto dai pulsanti sopra la
 * scena e lontano dagli altri marcatori (due sprite sovrapposti renderebbero ambiguo il tocco).
 * Restituisce l'id e il punto da toccare, in coordinate della pagina.
 */
async function tappableMarker(page: Page): Promise<{ id: string; x: number; y: number }> {
  // L'elenco sta sotto la scena: dopo un clic lì la pagina è scorsa e il canvas può essere
  // fuori dal viewport, dove nessun tocco arriva.
  await viewerCanvas(page).scrollIntoViewIfNeeded();
  const box = await viewerCanvas(page).boundingBox();
  if (box === null) throw new Error('Canvas not visible');
  const onScreen = (await snapshot(page)).pois.flatMap((poi) =>
    poi.screen === undefined
      ? []
      : [{ id: poi.id, x: box.x + poi.screen[0], y: box.y + poi.screen[1] }],
  );
  for (const candidate of onScreen) {
    const isolated = onScreen.every(
      (other) =>
        other === candidate || Math.hypot(other.x - candidate.x, other.y - candidate.y) > 40,
    );
    const onCanvas = await page.evaluate(
      ({ x, y }) => document.elementFromPoint(x, y)?.matches('canvas[data-viewer-canvas]') ?? false,
      candidate,
    );
    if (isolated && onCanvas) return candidate;
  }
  throw new Error(`No tappable marker among ${JSON.stringify(onScreen)}`);
}

test('the tour appears with the scene and lists the places in visit order', async ({ page }) => {
  await expect(tour(page)).toBeVisible();
  await expect(tour(page).getByRole('list', { name: 'Luoghi' }).getByRole('button')).toHaveText([
    'Basilica di San Sebastiano',
    'Corso Vittorio Emanuele',
    'Basilica di San Paolo Apostolo',
  ]);
  // Nessun luogo scelto: nessun elenco di POI aperto.
  await expect(tour(page).locator('[data-place-pois]:visible')).toHaveCount(0);
});

test('tapping a marker in the scene selects its point of interest', async ({ page, isMobile }) => {
  await tour(page).getByRole('button', { name: 'Basilica di San Sebastiano' }).click();
  const marker = await tappableMarker(page);

  if (isMobile) await page.touchscreen.tap(marker.x, marker.y);
  else await page.mouse.click(marker.x, marker.y);

  await expect
    .poll(async () =>
      (await snapshot(page)).pois.filter((poi) => poi.selected).map((poi) => poi.id),
    )
    .toEqual([marker.id]);
  const button = tour(page).locator(`button[data-poi="${marker.id}"]`);
  await expect(button).toHaveAttribute('aria-pressed', 'true');
  await expect(button).toBeVisible();
  await expect(status(page)).toHaveText(`Punto di interesse: ${await button.innerText()}`);
});

test('a drag that starts on a marker rotates the camera and selects nothing', async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, 'Dragging with the mouse is checked on desktop');
  await tour(page).getByRole('button', { name: 'Basilica di San Sebastiano' }).click();
  const marker = await tappableMarker(page);
  const before = (await snapshot(page)).cameraView;

  await page.mouse.move(marker.x, marker.y);
  await page.mouse.down();
  await page.mouse.move(marker.x + 60, marker.y, { steps: 5 });
  await page.mouse.up();

  await expect.poll(async () => (await snapshot(page)).cameraView).not.toEqual(before);
  expect((await snapshot(page)).pois.some((poi) => poi.selected)).toBe(false);
});

test('a point of interest button frames the marker and highlights it', async ({ page }) => {
  await tour(page).getByRole('button', { name: 'Basilica di San Paolo Apostolo' }).click();
  await expect(status(page)).toHaveText('Luogo: Basilica di San Paolo Apostolo');
  const pois = tour(page).getByRole('region', {
    name: 'Punti di interesse: Basilica di San Paolo Apostolo',
  });
  await expect(pois).toBeVisible();

  await pois.getByRole('button', { name: 'Cella campanaria' }).click();

  const state = await snapshot(page);
  const selected = state.pois.find((poi) => poi.selected);
  expect(selected?.id).toBe('san-paolo/bell-chamber');
  // La camera lo inquadra: il marcatore finisce al centro del canvas.
  const [x = 0, y = 0] = selected?.screen ?? [];
  expect(x).toBeCloseTo((state.viewport?.width ?? 0) / 2, 0);
  expect(y).toBeCloseTo((state.viewport?.height ?? 0) / 2, 0);
  await expect(pois.getByRole('button', { name: 'Cella campanaria' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(status(page)).toHaveText('Punto di interesse: Cella campanaria');
});

test('previous and next go round the places, also by touch', async ({ page, isMobile }) => {
  const next = tour(page).getByRole('button', { name: 'Luogo successivo' });
  const previous = tour(page).getByRole('button', { name: 'Luogo precedente' });
  const current = tour(page).locator('button[aria-current="step"]');
  const press = async (button: typeof next) => (isMobile ? button.tap() : button.click());

  await press(next);
  await expect(current).toHaveText('Basilica di San Sebastiano');
  await press(next);
  await expect(current).toHaveText('Corso Vittorio Emanuele');
  // Il Corso non ha ancora POI: l'elenco lo dice invece di restare vuoto.
  await expect(
    tour(page).getByText('Per questo luogo non ci sono ancora punti di interesse.'),
  ).toBeVisible();
  await press(previous);
  await press(previous);
  // Un anello: prima del primo luogo c'è l'ultimo.
  await expect(current).toHaveText('Basilica di San Paolo Apostolo');
  await expect(status(page)).toHaveText('Luogo: Basilica di San Paolo Apostolo');
});

test.describe('keyboard', () => {
  test.skip(({ isMobile }) => isMobile, 'Keyboard navigation is checked on desktop');

  test('[ and ] change place from the scene without scrolling the page', async ({ page }) => {
    const scene = page.locator('[data-viewer-scene]');
    await scene.focus();
    const scrollY = await page.evaluate(() => window.scrollY);

    await page.keyboard.press(']');
    await expect(status(page)).toHaveText('Luogo: Basilica di San Sebastiano');
    const arrival = (await snapshot(page)).cameraView;
    await page.keyboard.press(']');
    await page.keyboard.press('[');
    await expect(status(page)).toHaveText('Luogo: Basilica di San Sebastiano');
    // Di nuovo l'inquadratura d'arrivo (a meno degli arrotondamenti dei limiti della camera).
    const back = (await snapshot(page)).cameraView;
    for (const [axis, value] of (arrival?.position ?? []).entries()) {
      expect(back?.position[axis]).toBeCloseTo(value, 6);
    }
    await expect(scene).toBeFocused();
    expect(await page.evaluate(() => window.scrollY)).toBe(scrollY);
  });

  test('the point of interest buttons work with Tab and Enter', async ({ page }) => {
    await tour(page).getByRole('button', { name: 'Luogo successivo' }).focus();
    await page.keyboard.press('Enter');
    // Dopo "successivo", in ordine: precedente/successivo, i luoghi, poi i POI del luogo.
    let reached = false;
    for (let presses = 0; presses < 10 && !reached; presses += 1) {
      await page.keyboard.press('Tab');
      reached = await page.evaluate(
        () => document.activeElement?.getAttribute('data-poi') === 'san-sebastiano/staircase',
      );
    }
    expect(reached, 'staircase button reachable with Tab').toBe(true);
    await page.keyboard.press('Enter');

    expect((await snapshot(page)).pois.find((poi) => poi.selected)?.id).toBe(
      'san-sebastiano/staircase',
    );
    await expect(page.locator('[data-poi="san-sebastiano/staircase"]')).toBeFocused();
    await expect(status(page)).toHaveText('Punto di interesse: Scalinata');
  });
});

test('the open tour has no detectable WCAG A/AA violations', async ({ page }) => {
  await tour(page).getByRole('button', { name: 'Basilica di San Sebastiano' }).click();
  await tour(page).getByRole('button', { name: 'Scalinata' }).click();
  const results = await new AxeBuilder({ page })
    .include('[data-tour]')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(results.violations).toEqual([]);
});
