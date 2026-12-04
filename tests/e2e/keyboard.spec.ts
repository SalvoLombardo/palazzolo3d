import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

import { failOnConsoleErrors, openExplore, orbit } from './support/explore.ts';

/**
 * Scena utilizzabile solo da tastiera e finestra di aiuto (M1.5, docs/accessibility.md).
 * Con `?test` ogni passo da tastiera è applicato subito (niente inerzia).
 */

failOnConsoleErrors();
test.skip(({ isMobile }) => isMobile, 'Keyboard navigation is checked on desktop');

const scene = (page: Page) => page.locator('[data-viewer-scene]');
const helpDialog = (page: Page) => page.getByRole('dialog', { name: 'Come muoversi nella scena' });

/** Preme Tab finché il focus arriva sulla scena, come farebbe chi non usa il mouse. */
async function tabToScene(page: Page): Promise<void> {
  for (let presses = 0; presses < 20; presses += 1) {
    await page.keyboard.press('Tab');
    if (await scene(page).evaluate((element) => element === document.activeElement)) return;
  }
  throw new Error('The scene is not reachable with Tab');
}

test('the scene is reachable with Tab and the arrows rotate it without scrolling the page', async ({
  page,
}) => {
  await openExplore(page);
  await tabToScene(page);
  const before = await orbit(page);

  await page.keyboard.press('ArrowLeft');
  const rotated = await orbit(page);
  expect(rotated.position).not.toEqual(before.position);
  expect(rotated.distance).toBeCloseTo(before.distance, 3);

  // I tasti usati dalla scena non devono arrivare al browser (scroll della pagina): lo si
  // verifica leggendo `defaultPrevented` da un listener sulla finestra, che riceve l'evento
  // dopo la scena. Controllare solo lo scroll non basta: in questo layout Chrome non
  // scorrerebbe comunque, ma un altro browser o un altro layout sì.
  await page.evaluate(() => {
    const seen: boolean[] = [];
    (window as unknown as { seenDefaultPrevented: boolean[] }).seenDefaultPrevented = seen;
    window.addEventListener('keydown', (event) => seen.push(event.defaultPrevented));
  });
  const scrollY = await page.evaluate(() => window.scrollY);
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Tab');

  expect(
    await page.evaluate(
      () => (window as unknown as { seenDefaultPrevented: boolean[] }).seenDefaultPrevented,
    ),
  ).toEqual([true, true, false]);
  expect(await page.evaluate(() => window.scrollY)).toBe(scrollY);
});

test('+ and - zoom, Shift + arrows and WASD move the target', async ({ page }) => {
  await openExplore(page);
  await scene(page).focus();
  const before = await orbit(page);

  await page.keyboard.press('+');
  const zoomedIn = await orbit(page);
  expect(zoomedIn.distance).toBeCloseTo(before.distance / 1.2, 2);

  await page.keyboard.press('-');
  await page.keyboard.press('-');
  expect((await orbit(page)).distance).toBeGreaterThan(before.distance);

  await page.keyboard.press('Shift+ArrowUp');
  const panned = await orbit(page);
  expect(panned.target).not.toEqual(before.target);
  expect(panned.target[1]).toBeCloseTo(0, 3);

  await page.keyboard.press('d');
  expect((await orbit(page)).target).not.toEqual(panned.target);
});

test('arrows outside the scene keep their usual behaviour', async ({ page }) => {
  await openExplore(page);
  const before = await orbit(page);

  await page.getByRole('button', { name: 'Verso il nord' }).focus();
  await page.keyboard.press('ArrowLeft');

  expect((await orbit(page)).position).toEqual(before.position);
});

test('the help dialog opens from its button, traps focus, closes with Esc and returns focus', async ({
  page,
}) => {
  await openExplore(page);
  const opener = page.getByRole('button', { name: 'Comandi' });

  await opener.click();
  await expect(helpDialog(page)).toBeVisible();

  // Con la finestra modale il resto della pagina è inerte: il focus non ci arriva mai.
  for (let presses = 0; presses < 6; presses += 1) {
    await page.keyboard.press('Tab');
    const focusOutside = await page.evaluate(() => {
      const active = document.activeElement;
      const dialog = document.querySelector('dialog[data-help-dialog]');
      return active !== null && active !== document.body && !dialog?.contains(active);
    });
    expect(focusOutside, `focus escaped the dialog after ${presses + 1} Tab`).toBe(false);
  }

  await page.keyboard.press('Escape');
  await expect(helpDialog(page)).toBeHidden();
  await expect(opener).toBeFocused();
});

test('? on the scene opens the help; the close button brings focus back to the scene', async ({
  page,
}) => {
  await openExplore(page);
  await scene(page).focus();

  await page.keyboard.press('?');
  await expect(helpDialog(page)).toBeVisible();

  await helpDialog(page).getByRole('button', { name: 'Chiudi' }).click();
  await expect(helpDialog(page)).toBeHidden();
  await expect(scene(page)).toBeFocused();
});

test('the open help dialog has no detectable WCAG A/AA violations', async ({ page }) => {
  await openExplore(page);
  await page.getByRole('button', { name: 'Comandi' }).click();
  await expect(helpDialog(page)).toBeVisible();

  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(results.violations.map((violation) => violation.id)).toEqual([]);
});
