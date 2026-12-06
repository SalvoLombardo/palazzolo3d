/**
 * Quota del suolo in un punto qualunque della scena (M2.4.2): "a che altezza è il terreno
 * sotto (x, z)?". La usa la camera per non entrare nei pendii; in futuro servirà a posare
 * oggetti e segnaposto sul terreno.
 *
 * I layer registrano i triangoli della superficie (non le gonne, che sono verticali e stanno
 * sotto il bordo). Per non scorrere tutti i triangoli a ogni domanda, li si distribuisce in
 * una **griglia uniforme** sul piano orizzontale: ogni cella quadrata ricorda i triangoli che
 * la toccano, e una domanda guarda solo quelli della cella del punto. È lo stesso principio di
 * un indice in un database: si paga un po' di memoria per non fare una scansione completa.
 * Con poche migliaia di triangoli costruire la griglia richiede meno di un millisecondo.
 *
 * Dentro un triangolo la quota si interpola con le coordinate baricentriche, come fa la GPU
 * quando disegna: i tre pesi dicono "quanto" di ogni vertice c'è nel punto. Il risultato è
 * quindi esattamente la superficie che si vede.
 */

/** Lato delle celle della griglia, in metri: qualche triangolo per cella con la TIN del terreno. */
const DEFAULT_CELL_SIZE_M = 20;

/** Tolleranza per i punti sul bordo di un triangolo, che appartengono a entrambi i vicini. */
const EDGE_EPSILON = 1e-9;

/** La geometria di una superficie, come sta in un `BufferGeometry` indicizzato di Three.js. */
export interface SurfaceGeometry {
  /** x, y, z di ogni vertice, in coordinate di scena (metri). */
  readonly positions: ArrayLike<number>;
  /** Tre indici di vertice per triangolo. */
  readonly indices: ArrayLike<number>;
  /** Quanti triangoli, dall'inizio di `indices`, appartengono alla superficie. */
  readonly triangleCount: number;
}

/** Un triangolo come 9 numeri: x, y, z del primo vertice, poi del secondo e del terzo. */
type Triangle = readonly [number, number, number, number, number, number, number, number, number];

export class GroundHeight {
  private readonly cellSize: number;
  /** Superfici registrate: la chiave è di chi le ha aggiunte (di solito la sua mesh). */
  private readonly surfaces = new Map<unknown, readonly Triangle[]>();
  /** Cella → triangoli che la toccano. */
  private cells = new Map<string, Triangle[]>();

  constructor(cellSize = DEFAULT_CELL_SIZE_M) {
    this.cellSize = cellSize;
  }

  /** Quante superfici sono registrate. */
  get size(): number {
    return this.surfaces.size;
  }

  /** Registra (o sostituisce) la superficie identificata da `key`. */
  add(key: unknown, surface: SurfaceGeometry): void {
    const { positions, indices, triangleCount } = surface;
    if (triangleCount * 3 > indices.length) {
      throw new Error(
        `Surface has ${String(indices.length / 3)} triangles, not ${String(triangleCount)}`,
      );
    }
    // Una copia compatta, che resta valida anche se la geometria originale viene liberata.
    // `Number(…)`: un indice fuori dall'array darebbe `undefined`, cioè NaN, e un triangolo con
    // NaN non contiene nessun punto.
    const coordinate = (corner: number, axis: number): number =>
      Number(positions[Number(indices[corner]) * 3 + axis]);
    const triangles: Triangle[] = [];
    for (let t = 0; t < triangleCount; t += 1) {
      const [a, b, c] = [t * 3, t * 3 + 1, t * 3 + 2];
      triangles.push([
        coordinate(a, 0),
        coordinate(a, 1),
        coordinate(a, 2),
        coordinate(b, 0),
        coordinate(b, 1),
        coordinate(b, 2),
        coordinate(c, 0),
        coordinate(c, 1),
        coordinate(c, 2),
      ]);
    }
    this.surfaces.set(key, triangles);
    this.rebuild();
  }

  /** Toglie la superficie identificata da `key` (nessun effetto se non c'è). */
  remove(key: unknown): void {
    if (this.surfaces.delete(key)) this.rebuild();
  }

  /**
   * Quota del suolo sotto (x, z), o `undefined` se lì non c'è terreno. Dove più superfici si
   * sovrappongono vale la più alta: per chi la usa come limite inferiore è la scelta prudente.
   */
  heightAt(x: number, z: number): number | undefined {
    let best: number | undefined;
    for (const triangle of this.cells.get(this.cellKey(x, z)) ?? []) {
      const height = heightInTriangle(triangle, x, z);
      if (height !== undefined && (best === undefined || height > best)) best = height;
    }
    return best;
  }

  private cellKey(x: number, z: number): string {
    return `${String(Math.floor(x / this.cellSize))},${String(Math.floor(z / this.cellSize))}`;
  }

  /** Ricostruisce la griglia: ogni triangolo va in tutte le celle che il suo riquadro tocca. */
  private rebuild(): void {
    const cells = new Map<string, Triangle[]>();
    const cell = (value: number): number => Math.floor(value / this.cellSize);
    for (const triangles of this.surfaces.values()) {
      for (const triangle of triangles) {
        const [ax, , az, bx, , bz, cx, , cz] = triangle;
        for (let i = cell(Math.min(ax, bx, cx)); i <= cell(Math.max(ax, bx, cx)); i += 1) {
          for (let j = cell(Math.min(az, bz, cz)); j <= cell(Math.max(az, bz, cz)); j += 1) {
            const key = `${String(i)},${String(j)}`;
            const list = cells.get(key);
            if (list === undefined) cells.set(key, [triangle]);
            else list.push(triangle);
          }
        }
      }
    }
    this.cells = cells;
  }
}

/**
 * Quota del triangolo nel punto (x, z), o `undefined` se il punto è fuori. Coordinate
 * baricentriche sul piano orizzontale: se un peso è negativo il punto sta fuori.
 */
function heightInTriangle(triangle: Triangle, x: number, z: number): number | undefined {
  const [ax, ay, az, bx, by, bz, cx, cy, cz] = triangle;
  const det = (bx - ax) * (cz - az) - (cx - ax) * (bz - az);
  if (det === 0) return undefined; // triangolo degenere (o verticale, come una gonna)
  const wb = ((x - ax) * (cz - az) - (cx - ax) * (z - az)) / det;
  const wc = ((bx - ax) * (z - az) - (x - ax) * (bz - az)) / det;
  const wa = 1 - wb - wc;
  // Con NaN i confronti sono tutti falsi: il controllo è scritto "dentro", non "fuori".
  const inside = wa >= -EDGE_EPSILON && wb >= -EDGE_EPSILON && wc >= -EDGE_EPSILON;
  return inside ? wa * ay + wb * by + wc * cy : undefined;
}
