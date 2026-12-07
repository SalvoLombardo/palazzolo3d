import type { EnvironmentSettings } from '../../engine';

/**
 * Luce, cielo e nebbia di Palazzolo (M5.2), dalla guida di stile (docs/art-direction.md §2,
 * ADR-0021). Il motore offre il meccanismo, qui stanno i valori.
 *
 * **Mattina d'estate, verso le 8** (scelta del proprietario, 2026-12-07): il 21 giugno alle 8:00
 * ora solare, a 37,06° di latitudine, il sole è a 87° di azimut e 37° di elevazione. È l'unica ora
 * plausibile in cui prendono luce entrambe le facciate: San Paolo (155,6°) di sbieco, San
 * Sebastiano (9,4°, verso nord) con una luce radente da est.
 *
 * Le intensità sono tarate guardando le immagini di riferimento dei test visivi: una facciata in
 * ombra resta leggibile, la pietra al sole non diventa bianca.
 */
export const PALAZZOLO_ATMOSPHERE: EnvironmentSettings = {
  // Luce calda del mattino, ma non arancione: il colore della pietra resta riconoscibile.
  sun: { azimuthDeg: 87, elevationDeg: 37, color: '#ffecc8', intensity: 2.8 },
  // Cielo leggermente freddo nelle ombre, rimbalzo caldo dalla pietra e dalla terra.
  skyLight: { skyColor: '#dfeaf5', groundColor: '#8c7b5a', intensity: 1.6 },
  // Orizzonte velato di foschia chiara; il suo colore è anche quello della nebbia.
  sky: { zenithColor: '#8fb6d9', horizonColor: '#dfe0d8' },
  // Nessun effetto sui luoghi, che si guardano da poche centinaia di metri; il terreno più
  // lontano della vista d'insieme sfuma verso l'orizzonte.
  fog: { near: 800, far: 3000 },
};
