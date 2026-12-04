/**
 * Opzioni della pagina Esplora lette dall'URL.
 *
 * - `?test`: modalità deterministica per i test automatici (tempo congelato, DPR 1) più
 *   una sonda di sola lettura su `window` per verificare lo stato del motore dagli e2e.
 *   Non è un segreto né una funzione privilegiata: chiunque può aprirla, e non cambia
 *   nulla di ciò che la pagina può fare.
 *
 * Funzione pura sulla query string: si testa senza browser.
 */
export interface ExploreOptions {
  readonly testMode: boolean;
}

export function parseExploreOptions(search: string): ExploreOptions {
  return { testMode: new URLSearchParams(search).has('test') };
}
