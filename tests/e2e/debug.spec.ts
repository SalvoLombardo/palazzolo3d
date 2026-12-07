import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

import {
  failOnConsoleErrors,
  openExplore,
  SKY_BACKGROUND,
  viewerCanvas,
} from './support/explore.ts';

/**
 * Pannello di debug (M1.7, ADR-0009): visibile e scaricato solo con `?debug`, con i contatori
 * del renderer; nessuna violazione della CSP (né `<style>` né stili inline).
 */

failOnConsoleErrors();

const panel = (page: Page) => page.locator('[data-debug-panel]');
const stat = (page: Page, key: string) => page.locator(`[data-debug-stat="${key}"]`);

test('without ?debug there is no panel and its files are never downloaded', async ({ page }) => {
  const requests: string[] = [];
  page.on('request', (request) => requests.push(new URL(request.url()).pathname));

  await openExplore(page);
  await page.waitForLoadState('networkidle');

  await expect(panel(page)).toHaveCount(0);
  expect(requests.filter((path) => /debugpanel/i.test(path))).toEqual([]);
});

test('with ?debug the panel shows the renderer counters of the scene', async ({ page }) => {
  await openExplore(page, '?test&scene=test&debug');

  await expect(panel(page)).toBeVisible();
  await expect(panel(page)).toHaveAccessibleName('Debug');
  // Scena di prova: 5 solidi + il pilastro + il segnaposto della cappella (M4.4) + lo sfondo
  // (M5.2) = 8 draw call; texture: KTX2 del pilastro + DFG LUT + cielo e la sua cube map.
  await expect(stat(page, 'draw-calls')).toHaveText(String(7 + SKY_BACKGROUND.drawCalls));
  await expect(stat(page, 'textures')).toHaveText(String(2 + SKY_BACKGROUND.textures));
  await expect(stat(page, 'models')).toHaveText('1');
  await expect(stat(page, 'camera')).toHaveText('36.0, 25.0, 46.0');
  expect(Number((await stat(page, 'triangles').textContent())?.replace(/,/g, ''))).toBeGreaterThan(
    0,
  );
});

test('continuous rendering makes frames flow; at rest on-demand rendering goes back to 0 FPS', async ({
  page,
}) => {
  await openExplore(page, '?test&scene=test&debug');
  const fps = async (): Promise<number> => Number(await stat(page, 'fps').textContent());

  await expect.poll(fps, { timeout: 3000 }).toBe(0);

  await panel(page).getByLabel('Continuous rendering').check();
  await expect.poll(fps, { timeout: 3000 }).toBeGreaterThan(10);

  await panel(page).getByLabel('Continuous rendering').uncheck();
  await expect.poll(fps, { timeout: 3000 }).toBe(0);
});

test('the panel is removed with the engine and recreated once after the bfcache', async ({
  page,
}) => {
  await openExplore(page, '?test&scene=test&debug');
  await expect(panel(page)).toHaveCount(1);

  await page.evaluate(() =>
    window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true })),
  );
  await expect(panel(page)).toHaveCount(0);
  await expect(page.locator('link[href*="debugPanel"]')).toHaveCount(0);

  await page.evaluate(() =>
    window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })),
  );
  await expect(viewerCanvas(page)).toHaveAttribute('data-ready', '');
  await expect(panel(page)).toHaveCount(1);
});

test('the open debug panel has no detectable WCAG A/AA violations', async ({ page }) => {
  await openExplore(page, '?test&scene=test&debug');
  await expect(panel(page)).toBeVisible();

  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(results.violations.map((violation) => violation.id)).toEqual([]);
});
