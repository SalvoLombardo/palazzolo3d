// Tipi dell'ambiente di build (Vite, tramite Astro): `import.meta.env.BASE_URL` e gli import
// di file come URL (`…?url`, es. il worker del decoder Basis, ADR-0008).
//
// Perché un file versionato: Astro genera lo stesso riferimento in `.astro/types.d.ts`, ma solo
// dopo `astro sync`/`astro check`, e la cartella non è nel repository. In CI il lint gira prima
// del typecheck: senza questo file ESLint non conoscerebbe questi tipi.
/// <reference types="astro/client" />
