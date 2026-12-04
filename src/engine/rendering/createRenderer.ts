import { NeutralToneMapping, SRGBColorSpace, WebGLRenderer } from 'three';

import { rendererSettings, type QualityTier } from './QualityTier.ts';

/**
 * L'UNICO punto del progetto in cui si crea il `WebGLRenderer` (ADR-0002): se un giorno
 * si passerà a WebGPU, si cambierà qui e non in giro per il codice.
 *
 * Il renderer è l'oggetto che traduce scena e camera in comandi per la GPU e disegna nel
 * `<canvas>`. Vedi docs/glossary-3d.md#renderer.
 *
 * Questa funzione è volutamente sottile: la logica (parametri per livello, pixel ratio,
 * dimensioni) sta in funzioni pure testate a parte; qui resta solo ciò che richiede una
 * GPU vera, verificato dagli e2e nel browser.
 *
 * Lancia un errore se il browser non offre WebGL2: l'Engine lo intercetta durante `init`.
 */
export function createRenderer(canvas: HTMLCanvasElement, tier: QualityTier): WebGLRenderer {
  const renderer = new WebGLRenderer({ canvas, ...rendererSettings(tier) });

  // Spazio colore dell'immagine finale: sRGB, quello degli schermi. I calcoli di luce
  // avvengono in spazio lineare e vengono convertiti qui all'uscita.
  // Vedi docs/glossary-3d.md#spazio-colore-e-tone-mapping.
  renderer.outputColorSpace = SRGBColorSpace;

  // Tone mapping: comprime le luminosità troppo alte (il sole sulla pietra chiara) in un
  // intervallo visualizzabile, come l'esposizione di una fotografia. "Neutral" (Khronos PBR
  // Neutral) altera il meno possibile tinta e saturazione dei materiali: per riconoscere il
  // colore della pietra di Palazzolo conta più la fedeltà dell'effetto cinematografico.
  renderer.toneMapping = NeutralToneMapping;

  return renderer;
}
