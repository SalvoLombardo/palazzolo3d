import type { RgbImage } from './png.ts';

/**
 * Dati procedurali del modello di prova (M1.6): un pilastro in conci di calcare, come le
 * murature in pietra di Palazzolo. Serve a verificare l'intera catena di caricamento degli
 * asset (GLB + compressione meshopt + texture KTX2) con un file nostro, piccolo e senza
 * problemi di licenza. Lo assembla `scripts/build-test-model.ts`.
 *
 * Tutto è deterministico (stesso seme → stessi byte): rigenerare il modello non cambia nulla
 * se non cambia il codice.
 */

/** Generatore pseudo-casuale piccolo e ripetibile (mulberry32): niente `Math.random()`. */
export function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface AshlarOptions {
  /** Lato della texture in pixel: potenza di 2 per KTX2 e mipmap (asset-pipeline.md). */
  readonly size: number;
  /** Numero di filari (corsi di conci) nell'altezza della texture. */
  readonly courses: number;
  readonly mortarPx: number;
  readonly seed: number;
}

export const ASHLAR_DEFAULTS: AshlarOptions = { size: 256, courses: 4, mortarPx: 3, seed: 1 };

const LIMESTONE: readonly [number, number, number] = [214, 196, 160];
const MORTAR: readonly [number, number, number] = [150, 138, 116];

const clampByte = (value: number): number => Math.max(0, Math.min(255, Math.round(value)));

/**
 * Texture di conci squadrati sfalsati tra un filare e l'altro. È *ripetibile senza cuciture*
 * (tileable): i giunti verticali "girano" oltre il bordo destro e ogni filare ha la malta solo
 * in alto, così la texture si può affiancare a sé stessa in orizzontale e in verticale
 * (wrap REPEAT del campionatore). Vedi docs/glossary-3d.md#uv-mapping.
 */
export function ashlarTexture(options: AshlarOptions = ASHLAR_DEFAULTS): RgbImage {
  const { size, courses, mortarPx, seed } = options;
  if (size % courses !== 0)
    throw new Error(`size ${String(size)} is not divisible by ${String(courses)} courses`);
  const random = seededRandom(seed);
  const courseHeight = size / courses;
  const pixels = new Uint8Array(size * size * 3);

  for (let course = 0; course < courses; course += 1) {
    // Giunti verticali del filare: larghezze dei conci tra 0,3 e 0,55 volte la texture,
    // partendo da uno sfalsamento casuale; l'ultimo concio si chiude sul primo oltre il bordo.
    const offset = Math.floor(random() * size);
    const joints: number[] = [];
    for (let x = 0; x < size - courseHeight; x += Math.floor(size * (0.3 + random() * 0.25))) {
      joints.push((offset + x) % size);
    }
    joints.sort((a, b) => a - b);
    const tones = joints.map(() => (random() - 0.5) * 24);

    for (let y = course * courseHeight; y < (course + 1) * courseHeight; y += 1) {
      const mortarRow = y - course * courseHeight < mortarPx;
      for (let x = 0; x < size; x += 1) {
        // Concio che contiene x: l'ultimo giunto ≤ x, oppure (prima del primo giunto) l'ultimo
        // del filare, che continua dal bordo destro.
        let block = joints.length - 1;
        for (let index = 0; index < joints.length; index += 1) {
          if ((joints[index] ?? 0) <= x) block = index;
        }
        const jointDistance = (x - (joints[block] ?? 0) + size) % size;
        const isMortar = mortarRow || jointDistance < mortarPx;
        const grain = (random() - 0.5) * 12;
        const tone = isMortar ? grain : (tones[block] ?? 0) + grain;
        const base = isMortar ? MORTAR : LIMESTONE;
        const pixel = (y * size + x) * 3;
        pixels[pixel] = clampByte(base[0] + tone);
        pixels[pixel + 1] = clampByte(base[1] + tone);
        pixels[pixel + 2] = clampByte(base[2] + tone);
      }
    }
  }
  return { width: size, height: size, pixels };
}

/** Geometria indicizzata pronta per il glTF: attributi per vertice e indici dei triangoli. */
export interface BoxGeometryData {
  readonly positions: Float32Array<ArrayBuffer>;
  readonly normals: Float32Array<ArrayBuffer>;
  readonly uvs: Float32Array<ArrayBuffer>;
  readonly indices: Uint16Array<ArrayBuffer>;
}

type Vec3 = readonly [number, number, number];

/**
 * Le sei facce: normale, direzione "destra" e "su" della faccia vista da fuori. Con
 * destra × su = normale, i triangoli risultano in senso antiorario visti da fuori: è la faccia
 * "davanti" per glTF e WebGL (le facce di dietro non vengono disegnate).
 */
const FACES: readonly { normal: Vec3; right: Vec3; up: Vec3 }[] = [
  { normal: [0, 0, 1], right: [1, 0, 0], up: [0, 1, 0] },
  { normal: [1, 0, 0], right: [0, 0, -1], up: [0, 1, 0] },
  { normal: [0, 0, -1], right: [-1, 0, 0], up: [0, 1, 0] },
  { normal: [-1, 0, 0], right: [0, 0, 1], up: [0, 1, 0] },
  { normal: [0, 1, 0], right: [1, 0, 0], up: [0, 0, -1] },
  { normal: [0, -1, 0], right: [1, 0, 0], up: [0, 0, 1] },
];

/**
 * Parallelepipedo con la base sull'origine (Y = 0) e centrato in X/Z: i modelli dei luoghi
 * avranno l'origine alla base, così si appoggiano sul terreno senza calcoli (ADR-0003).
 *
 * Ogni faccia ha 4 vertici propri (24 in tutto) perché normale e UV cambiano da faccia a
 * faccia anche sullo stesso spigolo. Le UV sono in metri divisi per `metersPerTile`: la
 * texture si ripete con la stessa scala su ogni faccia, senza stirarsi.
 */
export function boxGeometry(size: Vec3, metersPerTile: number): BoxGeometryData {
  const half: Vec3 = [size[0] / 2, size[1] / 2, size[2] / 2];
  const center: Vec3 = [0, half[1], 0];
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  /** Mezza estensione della scatola lungo una direzione unitaria allineata agli assi. */
  const extent = (axis: Vec3): number =>
    Math.abs(axis[0]) * half[0] + Math.abs(axis[1]) * half[1] + Math.abs(axis[2]) * half[2];

  for (const [faceIndex, { normal, right, up }] of FACES.entries()) {
    const depth = extent(normal);
    const halfWidth = extent(right);
    const halfHeight = extent(up);
    // Angoli: basso-sinistra, basso-destra, alto-destra, alto-sinistra.
    for (const [sx, sy] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ] as const) {
      for (let axis = 0; axis < 3; axis += 1) {
        positions.push(
          (center[axis] ?? 0) +
            (normal[axis] ?? 0) * depth +
            (right[axis] ?? 0) * halfWidth * sx +
            (up[axis] ?? 0) * halfHeight * sy,
        );
      }
      normals.push(...normal);
      // In glTF l'origine delle UV è in alto a sinistra dell'immagine: v cresce verso il basso.
      uvs.push(((sx + 1) * halfWidth) / metersPerTile, ((1 - sy) * halfHeight) / metersPerTile);
    }
    const first = faceIndex * 4;
    indices.push(first, first + 1, first + 2, first, first + 2, first + 3);
  }

  return {
    positions: Float32Array.from(positions),
    normals: Float32Array.from(normals),
    uvs: Float32Array.from(uvs),
    indices: Uint16Array.from(indices),
  };
}
