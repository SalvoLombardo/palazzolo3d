/**
 * Opzioni della pagina Esplora lette dall'URL.
 *
 * - `?test`: modalità per i test automatici. Scena deterministica (tempo congelato, DPR 1,
 *   salti di camera istantanei) più una sonda di sola lettura su `window` per verificare lo
 *   stato del motore dagli e2e.
 * - `?test=live`: solo la sonda, con il tempo reale: serve ai test che verificano proprio
 *   le animazioni (es. una transizione di camera che deve durare, o non durare con
 *   `prefers-reduced-motion`).
 *
 * Non sono segreti né funzioni privilegiate: chiunque può aprirle e non cambiano nulla di
 * ciò che la pagina può fare. Funzione pura sulla query string: si testa senza browser.
 */
export interface ExploreOptions {
  /** Installa la sonda di test (`window.__palazzolo3dTest`). */
  readonly probe: boolean;
  /** Scena deterministica per i test visivi. */
  readonly deterministic: boolean;
}

export function parseExploreOptions(search: string): ExploreOptions {
  const test = new URLSearchParams(search).get('test');
  if (test === null) return { probe: false, deterministic: false };
  return { probe: true, deterministic: test !== 'live' };
}
