import { expect, test, type Page } from '@playwright/test';

import {
  canvasCenter,
  failOnConsoleErrors,
  openExplore,
  orbit,
  snapshot,
} from './support/explore.ts';

/**
 * Navigazione della camera (M1.4, ADR-0007): gesti con mouse e touch, limiti della scena,
 * salti tra inquadrature con e senza `prefers-reduced-motion`.
 *
 * Con `?test` la scena è deterministica (niente inerzia, salti istantanei): dopo un gesto
 * la camera è già nella posizione finale e si può confrontare subito. I limiti sono quelli
 * di `TEST_SCENE_CAMERA`: distanza 8–140 m, inclinazione ≤ 85°, bersaglio entro 45 m.
 */

failOnConsoleErrors();

const LIMITS = { minDistance: 8, maxDistance: 140, maxPolarDeg: 85, targetRadius: 45 };
const EPSILON = 1e-3;

type ExpectedView = Readonly<Record<'position' | 'target', readonly number[]>>;

/** Confronto con tolleranza: i controlli ricalcolano la posizione con trigonometria. */
async function expectView(page: Page, expected: ExpectedView): Promise<void> {
  const view = (await snapshot(page)).cameraView;
  for (const key of ['position', 'target'] as const) {
    expected[key].forEach((value, index) => {
      expect(view?.[key][index], `${key}[${index}]`).toBeCloseTo(value, 3);
    });
  }
}

test.describe('with a mouse', () => {
  test.skip(({ isMobile }) => isMobile, 'Mouse gestures are checked on desktop');

  async function drag(page: Page, dx: number, dy: number, button: 'left' | 'right' = 'left') {
    const center = await canvasCenter(page);
    await page.mouse.move(center.x, center.y);
    await page.mouse.down({ button });
    await page.mouse.move(center.x + dx, center.y + dy, { steps: 8 });
    await page.mouse.up({ button });
  }

  test('dragging rotates around the target at the same distance', async ({ page }) => {
    await openExplore(page);
    const before = await orbit(page);

    await drag(page, 200, 0);

    const after = await orbit(page);
    expect(after.position).not.toEqual(before.position);
    expect(after.distance).toBeCloseTo(before.distance, 3);
    expect(after.target).toEqual(before.target);
  });

  test('the camera never goes below the polar limit, i.e. never under the ground', async ({
    page,
  }) => {
    await openExplore(page);

    await drag(page, 0, -1000);

    const after = await orbit(page);
    expect(after.polarDeg).toBeLessThanOrEqual(LIMITS.maxPolarDeg + EPSILON);
    expect(after.position[1]).toBeGreaterThan(0);
  });

  test('the wheel zooms within the distance limits', async ({ page }) => {
    await openExplore(page);
    const center = await canvasCenter(page);
    await page.mouse.move(center.x, center.y);

    for (let step = 0; step < 40; step += 1) await page.mouse.wheel(0, 400);
    await expect.poll(async () => (await orbit(page)).distance).toBeCloseTo(LIMITS.maxDistance, 3);

    for (let step = 0; step < 60; step += 1) await page.mouse.wheel(0, -400);
    await expect.poll(async () => (await orbit(page)).distance).toBeCloseTo(LIMITS.minDistance, 3);
  });

  test('panning with the right button keeps the target on the ground and inside the place', async ({
    page,
  }) => {
    await openExplore(page);

    for (let step = 0; step < 6; step += 1) await drag(page, -400, -300, 'right');

    const after = await orbit(page);
    expect(after.target[1]).toBeCloseTo(0, 3);
    expect(after.targetDistanceFromOrigin).toBeLessThanOrEqual(LIMITS.targetRadius + EPSILON);
    expect(after.targetDistanceFromOrigin).toBeGreaterThan(0);
  });
});

test.describe('with touch', () => {
  test.skip(({ isMobile }) => !isMobile, 'Touch gestures are checked on the emulated phone');

  /**
   * Playwright non ha un'API per i gesti a più dita: si inviano eventi touch a Chromium
   * tramite il protocollo DevTools (CDP), come farebbe il touchscreen vero.
   */
  async function touch(
    page: Page,
    paths: readonly { from: { x: number; y: number }; to: { x: number; y: number } }[],
  ) {
    const client = await page.context().newCDPSession(page);
    const steps = 10;
    const pointsAt = (step: number) =>
      paths.map((path, id) => ({
        id,
        x: path.from.x + ((path.to.x - path.from.x) * step) / steps,
        y: path.from.y + ((path.to.y - path.from.y) * step) / steps,
      }));
    await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pointsAt(0) });
    for (let step = 1; step <= steps; step += 1) {
      await client.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: pointsAt(step),
      });
    }
    await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await client.detach();
  }

  test('one finger rotates the view', async ({ page }) => {
    await openExplore(page);
    const before = await orbit(page);
    const center = await canvasCenter(page);

    await touch(page, [{ from: center, to: { x: center.x + 150, y: center.y } }]);

    await expect.poll(async () => (await orbit(page)).position).not.toEqual(before.position);
    expect((await orbit(page)).distance).toBeCloseTo(before.distance, 3);
  });

  test('pinching zooms in and out within the limits', async ({ page }) => {
    await openExplore(page);
    const before = await orbit(page);
    const { x, y } = await canvasCenter(page);

    // Dita che si allontanano = avvicinarsi alla scena.
    for (let repeat = 0; repeat < 4; repeat += 1) {
      await touch(page, [
        { from: { x: x - 20, y }, to: { x: x - 150, y } },
        { from: { x: x + 20, y }, to: { x: x + 150, y } },
      ]);
    }
    const zoomedIn = await orbit(page);
    expect(zoomedIn.distance).toBeLessThan(before.distance);
    expect(zoomedIn.distance).toBeGreaterThanOrEqual(LIMITS.minDistance - EPSILON);

    // Dita che si avvicinano = allontanarsi, mai oltre il limite.
    for (let repeat = 0; repeat < 10; repeat += 1) {
      await touch(page, [
        { from: { x: x - 150, y }, to: { x: x - 20, y } },
        { from: { x: x + 150, y }, to: { x: x + 20, y } },
      ]);
    }
    const zoomedOut = await orbit(page);
    expect(zoomedOut.distance).toBeGreaterThan(zoomedIn.distance);
    expect(zoomedOut.distance).toBeLessThanOrEqual(LIMITS.maxDistance + EPSILON);
  });
});

test.describe('view buttons', () => {
  const NORTH = { position: [-10, 8, -14], target: [0, 0, -30] };
  const OVERVIEW = { position: [36, 25, 46], target: [0, 0, 0] };

  test('are hidden until the scene is ready, then reachable as real buttons', async ({ page }) => {
    await openExplore(page);
    const views = page.getByRole('group', { name: 'Inquadrature' });
    await expect(views.getByRole('button', { name: 'Verso il nord' })).toBeVisible();
    await expect(views.getByRole('button', { name: 'Vista d’insieme' })).toBeVisible();
  });

  test('jump to the bookmark (instant in test mode)', async ({ page }) => {
    await openExplore(page);

    await page.getByRole('button', { name: 'Verso il nord' }).click();
    await expectView(page, NORTH);

    await page.getByRole('button', { name: 'Vista d’insieme' }).click();
    await expectView(page, OVERVIEW);
  });

  test('animate the jump with normal motion preferences', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await openExplore(page, '?test=live&scene=test');

    await page.getByRole('button', { name: 'Verso il nord' }).click();
    // Subito dopo il clic la camera è ancora vicina al punto di partenza…
    const start = await snapshot(page);
    expect(start.cameraView?.position[0]).toBeGreaterThan(0);
    // …poi arriva a destinazione nel giro di qualche frame (la transizione dura < 2 s).
    await expect
      .poll(async () => (await snapshot(page)).cameraView?.position[0], { timeout: 5000 })
      .toBeCloseTo(NORTH.position[0] ?? 0, 3);
  });

  test('cut straight to the bookmark with prefers-reduced-motion', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openExplore(page, '?test=live&scene=test');

    await page.getByRole('button', { name: 'Verso il nord' }).click();

    // Nessuna attesa: con movimento ridotto il salto è immediato, già al clic.
    await expectView(page, NORTH);
  });
});
