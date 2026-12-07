import { defineConfig, devices } from '@playwright/test';

/**
 * Configurazione Playwright (docs/testing.md §2-3).
 *
 * - `e2e-desktop` / `e2e-mobile`: flussi utente e accessibilità sulla build di produzione.
 * - `visual`: regressione visiva. Esiste SOLO quando PLAYWRIGHT_VISUAL=1, variabile
 *   impostata da scripts/test-visual.sh dentro il container Docker ufficiale di Playwright.
 *   Così le immagini di riferimento vengono generate e confrontate sempre nello stesso
 *   ambiente: sul Mac (GPU, font e antialiasing diversi) i pixel non coinciderebbero.
 * - `e2e-webkit`: il motore di Safari (e di TUTTI i browser su iPhone e iPad) per i test in
 *   cui i browser si comportano diversamente: il worker del decoder KTX2 con la propria CSP
 *   (ADR-0008) e la memoria. Anche questo solo nel container, che contiene già WebKit:
 *   in locale non serve installare altri browser.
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
      // Nessun pixel diverso ammesso (taratura di M1.3.3). Le immagini si generano e si
      // confrontano sempre nello stesso container, con WebGL via SwiftShader (software) e
      // la modalità deterministica della scena: lo stesso codice dà gli stessi pixel.
      // Una tolleranza in percentuale nasconderebbe modifiche vere: con lo 0,1% passava
      // inosservata un'intera riga di testo aggiunta alla home. Anche la soglia sul colore
      // del singolo pixel è a zero (M5.2): quella predefinita (0,2) lasciava passare un
      // cambio di luce che ricolorava il 99,8% dei pixel della vista "nord" della scena di
      // prova, fino a 68 livelli su 255 per canale. Un'unica eccezione motivata, la vista
      // d'insieme del mondo (tests/visual/explore.spec.ts).
      maxDiffPixels: 0,
      threshold: 0,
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
            name: 'e2e-webkit',
            testDir: 'tests/e2e',
            testMatch: /(assets|memory)\.spec\.ts$/,
            use: { ...devices['Desktop Safari'] },
          },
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
