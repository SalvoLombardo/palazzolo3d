/**
 * Opzioni della pagina Esplora lette dall'URL.
 *
 * - `?test`: modalità per i test automatici. Scena deterministica (tempo congelato, DPR 1,
 *   salti di camera istantanei) più una sonda di sola lettura su `window` per verificare lo
 *   stato del motore dagli e2e.
 * - `?test=live`: solo la sonda, con il tempo reale: serve ai test che verificano proprio
 *   le animazioni (es. una transizione di camera che deve durare, o non durare con
 *   `prefers-reduced-motion`).
 * - `?debug`: pannello di debug con FPS, draw call, triangoli e memoria GPU (ADR-0009),
 *   scaricato solo in questo caso. Si combina con le altre (`?test&debug`).
 * - `?scene=test`: la scena di prova del motore al posto del terreno di Palazzolo (M2.4.1),
 *   per gli e2e che hanno bisogno di una geometria nota. Ogni altro valore dà il mondo vero.
 *
 * Non sono segreti né funzioni privilegiate: chiunque può aprirle e non cambiano nulla di
 * ciò che la pagina può fare. Funzione pura sulla query string: si testa senza browser.
 */
/** Le scene disponibili: il mondo vero e quella di prova del motore. */
export type SceneId = 'world' | 'test';

export interface ExploreOptions {
  /** Installa la sonda di test (`window.__palazzolo3dTest`). */
  readonly probe: boolean;
  /** Scena deterministica per i test visivi. */
  readonly deterministic: boolean;
  /** Mostra il pannello di debug. */
  readonly debug: boolean;
  /** Quale scena mostrare. */
  readonly scene: SceneId;
}

export function parseExploreOptions(search: string): ExploreOptions {
  const params = new URLSearchParams(search);
  const test = params.get('test');
  return {
    probe: test !== null,
    deterministic: test !== null && test !== 'live',
    debug: params.has('debug'),
    // Confronto con un valore fisso: il parametro non diventa mai un percorso o un nome.
    scene: params.get('scene') === 'test' ? 'test' : 'world',
  };
}
