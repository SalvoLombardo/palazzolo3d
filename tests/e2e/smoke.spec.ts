import { expect, test, type ConsoleMessage } from '@playwright/test';

/**
 * Smoke test: le pagine principali esistono, sono nella lingua giusta e navigabili.
 * Ogni test fallisce anche se compaiono errori in console (vedi `afterEach`).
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

test('the root redirects to the Italian home', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveURL(/\/it\/$/);
});

test('the Italian home is in Italian', async ({ page }) => {
  await page.goto('/it/');
  await expect(page.locator('html')).toHaveAttribute('lang', 'it');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Palazzolo Acreide in 3D');
  await expect(page).toHaveTitle(/Palazzolo Acreide 3D/);
});

test('the English home is in English', async ({ page }) => {
  await page.goto('/en/');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.getByText('Skip to content')).toBeAttached();
});

test('the language switcher leads to the other language', async ({ page }) => {
  await page.goto('/it/');
  const languageNav = page.getByRole('navigation', { name: 'Lingua' });
  await languageNav.getByRole('link', { name: 'English' }).click();

  await expect(page).toHaveURL(/\/en\/$/);
  await expect(
    page.getByRole('navigation', { name: 'Language' }).locator('[aria-current="page"]'),
  ).toHaveText('English');
});

test('the skip link is the first focusable element and moves focus to main', async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, 'Keyboard navigation is checked on desktop');
  await page.goto('/it/');

  await page.keyboard.press('Tab');
  const skipLink = page.getByRole('link', { name: 'Salta al contenuto' });
  await expect(skipLink).toBeFocused();
  await expect(skipLink).toBeInViewport();

  await page.keyboard.press('Enter');
  await expect(page.locator('main')).toBeFocused();
});
