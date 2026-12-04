// @ts-check
/**
 * Confini tra i moduli (docs/architecture.md §4), fatti rispettare dal lint.
 *
 * Perché in un file a parte: lo stesso oggetto è usato da eslint.config.js e dal test
 * tests/unit/eslint-rules.test.ts, che verifica che le regole blocchino davvero gli
 * import vietati. Una regola di architettura non testata tende a smettere di funzionare
 * in silenzio (per esempio dopo uno spostamento di cartelle).
 *
 * I pattern seguono la sintassi di .gitignore e vengono confrontati con la stringa
 * dell'import così come è scritta (es. '../app/viewer').
 */

/** @type {import('eslint').Linter.Config[]} */
export const moduleBoundaries = [
  {
    // Il MOTORE non conosce l'applicazione, i contenuti, le pagine, le traduzioni né Astro:
    // riceve solo dati già validati tramite la sua API pubblica. Così è riusabile e
    // testabile in isolamento, e i contenuti possono cambiare senza toccarlo.
    name: 'palazzolo/boundaries/engine',
    files: ['src/engine/**/*.{ts,js}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: [
                '**/app',
                '**/app/**',
                '**/content',
                '**/content/**',
                '**/pages/**',
                '**/components/**',
                '**/layouts/**',
                '**/i18n',
                '**/i18n/**',
              ],
              message:
                'The engine must not depend on app, content, pages or i18n (docs/architecture.md §4).',
            },
            {
              group: ['astro', 'astro/**', 'astro:*', '@astrojs/**'],
              message: 'The engine must stay framework-agnostic: no Astro imports (ADR-0001).',
            },
          ],
        },
      ],
    },
  },
  {
    // L'APPLICAZIONE usa il motore solo dalla porta principale (src/engine/index.ts):
    // i moduli interni del motore possono cambiare senza rompere chi lo usa.
    name: 'palazzolo/boundaries/app',
    files: ['src/app/**/*.{ts,js}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['**/engine/*/**'],
              message: "Import the engine only through its public API ('../engine').",
            },
          ],
        },
      ],
    },
  },
  {
    // PAGINE e COMPONENTI non parlano direttamente con il motore: passano da app/.
    name: 'palazzolo/boundaries/site',
    files: [
      'src/pages/**/*.{ts,js,astro}',
      'src/components/**/*.{ts,js,astro}',
      'src/layouts/**/*.{ts,js,astro}',
    ],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['**/engine', '**/engine/**'],
              message: 'Pages and components must use the 3D viewer through src/app/.',
            },
          ],
        },
      ],
    },
  },
];
