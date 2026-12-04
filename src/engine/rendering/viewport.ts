import { computePixelRatio, type QualityTier } from './QualityTier.ts';

/**
 * Dimensioni dell'area di disegno. `width` e `height` sono in pixel CSS (quelli del
 * layout della pagina); il canvas avrà `width × pixelRatio` pixel reali.
 */
export interface Viewport {
  readonly width: number;
  readonly height: number;
  readonly pixelRatio: number;
  /** Rapporto d'aspetto larghezza/altezza: serve alla camera per non deformare l'immagine. */
  readonly aspect: number;
}

/**
 * Calcola il viewport dalle dimensioni CSS del canvas. Restituisce `undefined` se l'area
 * è vuota (canvas nascosto con `display: none`, pagina in background): in quel caso non
 * si ridimensiona nulla, altrimenti l'aspetto diventerebbe 0 o infinito.
 */
export function computeViewport(
  cssWidth: number,
  cssHeight: number,
  devicePixelRatio: number,
  tier: QualityTier,
): Viewport | undefined {
  if (!(cssWidth > 0) || !(cssHeight > 0)) return undefined;
  return {
    width: cssWidth,
    height: cssHeight,
    pixelRatio: computePixelRatio(devicePixelRatio, tier),
    aspect: cssWidth / cssHeight,
  };
}

export function sameViewport(a: Viewport | undefined, b: Viewport): boolean {
  return a?.width === b.width && a.height === b.height && a.pixelRatio === b.pixelRatio;
}
