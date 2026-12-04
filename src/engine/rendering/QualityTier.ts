/**
 * Livelli di qualità del rendering ("tier") e parametri che ne derivano.
 *
 * Un telefono di fascia media non può disegnare quanto un portatile: invece di un'unica
 * configurazione si definiscono pochi livelli, ciascuno con i propri limiti
 * (docs/performance.md#budget-di-rendering-mobile-di-fascia-media-tier-medio).
 * In M1.2 il livello si sceglie all'avvio; la scelta automatica e l'adattamento a
 * runtime in base ai tempi di frame arriveranno in M7.
 */
export const QUALITY_TIERS = ['low', 'medium', 'high'] as const;
export type QualityTier = (typeof QUALITY_TIERS)[number];

export const DEFAULT_QUALITY_TIER: QualityTier = 'medium';

/**
 * Pixel ratio massimo per livello. Il device pixel ratio (DPR) è il rapporto tra pixel
 * fisici e pixel CSS: 3 su molti telefoni. Disegnare a DPR 3 costa 9 volte i pixel di
 * DPR 1, e oltre 1,5–2 la differenza a occhio è minima: è il primo parametro da limitare.
 * Vedi docs/glossary-3d.md#device-pixel-ratio.
 */
const MAX_PIXEL_RATIO: Readonly<Record<QualityTier, number>> = {
  low: 1,
  medium: 1.5,
  high: 2,
};

/** Pixel ratio da usare: quello del dispositivo, limitato dal livello di qualità. */
export function computePixelRatio(devicePixelRatio: number, tier: QualityTier): number {
  // Valori non validi (0, NaN: possibili in ambienti senza schermo) → 1.
  const ratio = Number.isFinite(devicePixelRatio) && devicePixelRatio > 0 ? devicePixelRatio : 1;
  return Math.min(ratio, MAX_PIXEL_RATIO[tier]);
}

/** Parametri di creazione del contesto WebGL che dipendono dal livello. */
export interface RendererSettings {
  /**
   * Antialiasing MSAA: smussa i bordi "a scalini" dei triangoli calcolando più campioni
   * per pixel. Costa memoria e banda; nel livello basso si rinuncia, anche perché con
   * pixel ratio 1 gli scalini si vedono ma il frame rate conta di più.
   */
  readonly antialias: boolean;
  /**
   * Suggerimento al browser su quale GPU usare nei dispositivi che ne hanno due:
   * `high-performance` solo nel livello alto, per non scaricare la batteria dei portatili.
   */
  readonly powerPreference: WebGLPowerPreference;
}

export function rendererSettings(tier: QualityTier): RendererSettings {
  return {
    antialias: tier !== 'low',
    powerPreference: tier === 'high' ? 'high-performance' : 'default',
  };
}
