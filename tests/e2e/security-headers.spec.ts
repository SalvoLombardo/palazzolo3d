import { expect, test } from '@playwright/test';

/**
 * Header di sicurezza (docs/security.md#header-http).
 *
 * In locale e in CI il server di test applica public/_headers come farà l'hosting; quando
 * ci saranno i deploy di anteprima (M0.5) lo stesso test girerà sull'URL di anteprima.
 * Le violazioni della CSP compaiono come errori in console: i test smoke falliscono se
 * ce n'è anche una sola.
 */
test('pages are served with the security headers', async ({ request }) => {
  const response = await request.get('/it/');
  expect(response.status()).toBe(200);

  const headers = response.headers();
  expect(headers['content-security-policy']).toContain("default-src 'self'");
  expect(headers['x-content-type-options']).toBe('nosniff');
  expect(headers['referrer-policy']).toBe('strict-origin-when-cross-origin');
  expect(headers['permissions-policy']).toContain('camera=()');
  expect(headers['cross-origin-opener-policy']).toBe('same-origin');
  expect(headers['strict-transport-security']).toMatch(/max-age=\d+/);
});

test('hashed assets are cached as immutable', async ({ page, request }) => {
  await page.goto('/it/');
  const stylesheet = await page.locator('link[rel="stylesheet"]').first().getAttribute('href');
  expect(stylesheet).toMatch(/^\/_astro\//);

  const response = await request.get(stylesheet ?? '');
  expect(response.headers()['cache-control']).toContain('immutable');
});

test('hosting configuration files are never served', async ({ request }) => {
  expect((await request.get('/_headers')).status()).toBe(404);
});

test('a CSP-violating inline script is blocked', async ({ page }) => {
  // Controprova: la CSP è davvero attiva. Uno script inline iniettato non deve eseguire.
  const violations: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') violations.push(message.text());
  });
  await page.goto('/it/');
  await page.evaluate(() => {
    const script = document.createElement('script');
    script.textContent = 'document.body.dataset.injected = "yes";';
    document.body.append(script);
  });
  await expect(page.locator('body')).not.toHaveAttribute('data-injected', 'yes');
  expect(violations.join('\n')).toContain('Content Security Policy');
});
