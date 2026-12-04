import { defineConfig, devices } from '@playwright/test';

/**
 * Configurazione Playwright (docs/testing.md §2-3).
 *
 * - `e2e-desktop` / `e2e-mobile`: flussi utente e accessibilità sulla build di produzione.
 * - `visual`: regressione visiva. Esiste SOLO quando PLAYWRIGHT_VISUAL=1, variabile
 *   impostata da scripts/test-visual.sh dentro il container Docker ufficiale di Playwright.
 *   Così le immagini di riferimento vengono generate e confrontate sempre nello stesso
 *   ambiente: sul Mac (GPU, font e antialiasing diversi) i pixel non coinciderebbero.
 */
const isCI = Boolean(process.env.CI);
const runVisual = process.env.PLAYWRIGHT_VISUAL === '1';
// Porta dedicata ai test, diversa da quella di `astro dev` (4321): un server di sviluppo
// lasciato aperto non deve mai essere scambiato per la build da testare.
const port = 4329;
const baseURL = `http://127.0.0.1:${port}`;

export default defineConfig({
  forbidOnly: isCI,
  retries: isCI ? 1 : 0,
  reporter: isCI ? [['list'], ['html', { open: 'never' }]] : [['list']],
  use: {
    baseURL,
    trace: 'retain-on-failure',
  },
  // Niente suffisso di piattaforma nei nomi degli screenshot: esiste un solo ambiente (Docker/Linux).
  snapshotPathTemplate: '{testDir}/__screenshots__/{testFilePath}/{arg}-{projectName}{ext}',
  expect: {
    toHaveScreenshot: {
      // Tolleranza minima, da tarare quando arriverà la scena WebGL (M1.3.3).
      maxDiffPixelRatio: 0.001,
      animations: 'disabled',
    },
  },
  projects: [
    {
      name: 'e2e-desktop',
      testDir: 'tests/e2e',
      use: { ...devices['Desktop Chrome'] },
    },
    {
      name: 'e2e-mobile',
      testDir: 'tests/e2e',
      // Emulazione di uno smartphone (viewport, densità, touch) con Chromium.
      use: { ...devices['Pixel 7'] },
    },
    ...(runVisual
      ? [
          {
            name: 'visual',
            testDir: 'tests/visual',
            use: {
              ...devices['Desktop Chrome'],
              viewport: { width: 1280, height: 720 },
              deviceScaleFactor: 1,
            },
          },
        ]
      : []),
  ],
  // Serve la build statica (dist/) come farebbe il CDN, CON gli header di public/_headers:
  // i test girano sul prodotto vero, non sul server di sviluppo. La build va eseguita
  // prima (vedi script test:e2e). Perché non `astro preview`: vedi scripts/serve-dist.ts.
  webServer: {
    command: `node scripts/serve-dist.ts --host 127.0.0.1 --port ${port}`,
    url: `${baseURL}/it/`,
    // Mai riusare un server già attivo: potrebbe essere un altro processo senza gli header
    // di produzione, e i test darebbero risultati fuorvianti.
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
