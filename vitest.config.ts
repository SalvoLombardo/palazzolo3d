/// <reference types="vitest/config" />
import { getViteConfig } from 'astro/config';

// `getViteConfig` riusa la configurazione Vite di Astro: i test vedono lo stesso
// ambiente della build (stessi plugin e risoluzione dei moduli), senza duplicarla.
export default getViteConfig({
  test: {
    // Unit test accanto al codice (`*.test.ts`) o in tests/unit/.
    // I test e2e/visivi di Playwright stanno in tests/e2e e tests/visual e NON passano da qui.
    include: ['src/**/*.test.ts', 'tests/unit/**/*.test.ts', 'scripts/**/*.test.ts'],
    environment: 'node',
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts', 'scripts/**/*.ts'],
      // I file `*.fixture.ts` sono finti usati dai test, non codice da coprire.
      exclude: ['**/*.test.ts', '**/*.fixture.ts', '**/*.d.ts'],
      reporter: ['text', 'html', 'json-summary'],
      // Soglie solo sui moduli di logica (docs/testing.md §1): nucleo del motore,
      // coordinate, contenuti, asset, mondo, i18n e la logica di app/ (sessione e opzioni
      // della pagina Esplora). Il codice di sola presentazione e il cablaggio con il DOM
      // (boot.ts, viewer.ts) non hanno soglia: li verificano gli e2e.
      thresholds: {
        'src/i18n/**/*.ts': { lines: 80, functions: 80, branches: 80, statements: 80 },
        'src/engine/core/**/*.ts': { lines: 80, functions: 80, branches: 80, statements: 80 },
        'src/engine/rendering/**/*.ts': { lines: 80, functions: 80, branches: 80, statements: 80 },
        'src/engine/camera/**/*.ts': { lines: 80, functions: 80, branches: 80, statements: 80 },
        'src/engine/geo/**/*.ts': { lines: 80, functions: 80, branches: 80, statements: 80 },
        'src/engine/assets/**/*.ts': { lines: 80, functions: 80, branches: 80, statements: 80 },
        'src/engine/world/**/*.ts': { lines: 80, functions: 80, branches: 80, statements: 80 },
        'src/content/schema/**/*.ts': { lines: 80, functions: 80, branches: 80, statements: 80 },
        'src/app/explore/{session,options,tour}.ts': {
          lines: 80,
          functions: 80,
          branches: 80,
          statements: 80,
        },
      },
    },
  },
});
