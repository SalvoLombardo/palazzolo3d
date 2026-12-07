import { defineConfig } from 'astro/config';

import { assetManifestPlugin } from './scripts/lib/asset-manifest';
import { DEFAULT_LOCALE, LOCALES } from './src/i18n/locales';

// Configurazione del "guscio" statico del sito (ADR-0001).
// Il motore 3D non dipende da nulla di quanto è configurato qui.
export default defineConfig({
  // Sito interamente statico: nessun server a runtime (architecture.md §1).
  output: 'static',

  i18n: {
    locales: [...LOCALES],
    defaultLocale: DEFAULT_LOCALE,
    routing: {
      // Ogni lingua ha il proprio prefisso, anche l'italiano (/it/, /en/):
      // URL prevedibili e simmetrici, più semplici da gestire per SEO e hreflang.
      prefixDefaultLocale: true,
    },
  },

  // La radice porta alla versione italiana. In una build statica Astro genera una pagina
  // con meta refresh e un link visibile; sull'hosting verrà sostituita da un vero 301
  // (M0.5). Nessun redirect basato sulla lingua del browser: è imprevedibile per l'utente.
  redirects: {
    '/': `/${DEFAULT_LOCALE}/`,
  },

  build: {
    // Mai CSS inline nell'HTML: così la Content Security Policy può restare
    // `style-src 'self'` senza 'unsafe-inline' (docs/security.md#header-http).
    inlineStylesheets: 'never',
  },

  // URL con la barra finale, coerenti con le cartelle generate dalla build statica.
  trailingSlash: 'always',

  vite: {
    // Il manifest dei modelli 3D di `public/models/`, generato a ogni build (ADR-0019).
    plugins: [assetManifestPlugin()],
    build: {
      // L'avviso di Vite scatta oltre 500 KB *non compressi*: il motore 3D (Three.js) li
      // supera per natura. Il controllo che conta è il budget sul peso compresso di ogni
      // chunk (budgets.json, `npm run check:budgets`); qui si alza la soglia solo per non
      // avere un avviso permanente che abituerebbe a ignorare gli avvisi.
      chunkSizeWarningLimit: 800,
    },
  },
});
