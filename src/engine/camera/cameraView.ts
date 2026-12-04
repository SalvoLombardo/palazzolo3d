/**
 * Descrizione "a dati" della camera: semplici tuple di numeri, come arriveranno dai
 * contenuti (i bookmark dei luoghi, docs/architecture.md "Modello dei contenuti"). Il
 * motore le converte in oggetti Three.js solo al suo interno.
 */

/** Punto o vettore nella scena, in metri: [x = Est, y = su, z = Sud] (ADR-0003). */
export type Vec3Tuple = readonly [number, number, number];

/** Un'inquadratura: da dove guarda la camera e quale punto guarda. */
export interface CameraView {
  readonly position: Vec3Tuple;
  readonly target: Vec3Tuple;
}

/**
 * Limiti della navigazione in orbita. La camera ruota attorno al bersaglio come su una
 * sfera: la distanza è il raggio, l'angolo polare è l'inclinazione rispetto alla verticale
 * (0° = guardare dall'alto, 90° = all'altezza del bersaglio). Vedi
 * docs/glossary-3d.md#coordinate-sferiche.
 */
export interface OrbitConstraints {
  /** Distanza minima camera–bersaglio: impedisce di "entrare" negli oggetti. */
  readonly minDistance: number;
  /** Distanza massima: oltre, il luogo diventa troppo piccolo per essere utile. */
  readonly maxDistance: number;
  /**
   * Inclinazione massima, in gradi. Sotto 90° la camera resta sempre più in alto del
   * bersaglio: con il bersaglio a terra non può finire sotto il suolo.
   */
  readonly maxPolarAngleDeg: number;
  /** Il bersaglio resta dentro questa sfera: non si può "scappare" dal luogo con il pan. */
  readonly bounds: { readonly center: Vec3Tuple; readonly radius: number };
}

/** Configurazione della camera di una scena: inquadratura iniziale e limiti. */
export interface CameraSetup {
  readonly view: CameraView;
  readonly constraints: OrbitConstraints;
}

/**
 * Controlla la coerenza dei limiti e fallisce in modo esplicito: un errore nei dati di
 * un luogo deve emergere subito, non come una camera bloccata o che attraversa il suolo.
 */
export function assertValidConstraints(constraints: OrbitConstraints): void {
  const { minDistance, maxDistance, maxPolarAngleDeg, bounds } = constraints;
  if (!(minDistance > 0) || !(maxDistance >= minDistance)) {
    throw new Error(`Invalid orbit distances: min ${minDistance}, max ${maxDistance}`);
  }
  if (!(maxPolarAngleDeg > 0 && maxPolarAngleDeg < 90)) {
    throw new Error(`maxPolarAngleDeg must be between 0 and 90 (excluded): ${maxPolarAngleDeg}`);
  }
  if (!(bounds.radius >= 0)) {
    throw new Error(`Invalid bounds radius: ${bounds.radius}`);
  }
}
