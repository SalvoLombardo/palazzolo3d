/**
 * Il browser offre WebGL2? Si prova a ottenere un contesto da un canvas temporaneo.
 *
 * Sta in `app/` e non nel motore per una ragione di peso: questo controllo gira PRIMA di
 * scaricare il motore (Three.js, oltre 100 KB compressi). Importare qualunque cosa da
 * `src/engine` qui porterebbe il motore nel JavaScript iniziale della pagina, che il
 * budget vieta (docs/performance.md). Senza WebGL2 la pagina mostra un messaggio e non
 * scarica nulla.
 *
 * Il contesto di prova viene rilasciato subito (`WEBGL_lose_context`): i browser
 * concedono pochi contesti WebGL per pagina e il motore deve poterne creare uno suo.
 */
export function supportsWebGL2(doc: Document): boolean {
  try {
    const context = doc.createElement('canvas').getContext('webgl2');
    if (context === null) return false;
    context.getExtension('WEBGL_lose_context')?.loseContext();
    return true;
  } catch {
    return false;
  }
}
