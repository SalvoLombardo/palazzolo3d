import { BufferAttribute, BufferGeometry } from 'three';

/**
 * Costruttore di geometrie fatte di **solidi convessi** (M4.3, ADR-0018): scatole, prismi,
 * piramidi, cilindri, cupole. Lo usano i segnaposto procedurali dei monumenti
 * (docs/glossary-3d.md#generazione-procedurale).
 *
 * Tutti i pezzi finiscono in **una sola geometria**: una mesh, quindi una draw call per
 * monumento, invece di una per pezzo (docs/glossary-3d.md#draw-call). I triangoli non
 * condividono vertici (geometria non indicizzata): ogni faccia ha la sua normale, e gli
 * spigoli restano netti come in un edificio, invece di sfumare come su una superficie curva
 * (docs/glossary-3d.md#normali).
 *
 * Il verso dei triangoli. La GPU disegna solo il lato "davanti" di un triangolo: quello da
 * cui i vertici si vedono in senso antiorario (backface culling). Sbagliare l'ordine di un
 * vertice rende invisibile la faccia. Invece di scrivere a mano l'ordine giusto per ogni
 * faccia, ogni solido passa un punto **interno**: in un solido convesso la normale esterna
 * di ogni faccia si allontana da qualunque punto interno, quindi se un triangolo "guarda"
 * verso l'interno se ne scambiano due vertici. Una regola sola, verificabile nei test.
 *
 * Niente coordinate UV: i segnaposto hanno un colore uniforme, senza texture
 * (docs/glossary-3d.md#uv-mapping).
 */

export type Vec3 = readonly [x: number, y: number, z: number];
/** Punto su un piano: (x, y) per i profili dei prismi, (x, z) per le piante. */
export type Vec2 = readonly [number, number];

/** Sotto quest'area (m² × 2) un triangolo è degenere: tre punti allineati, nessuna faccia. */
const DEGENERATE_AREA = 1e-9;

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const scale = (a: Vec3, factor: number): Vec3 => [a[0] * factor, a[1] * factor, a[2] * factor];

export class SolidBuilder {
  private readonly positions: number[] = [];
  private readonly normals: number[] = [];

  /** Triangoli aggiunti finora. */
  get triangleCount(): number {
    return this.positions.length / 9;
  }

  /**
   * Aggiunge una faccia piana e convessa, divisa a ventaglio in triangoli. `interior` è un
   * punto dentro il solido a cui la faccia appartiene. `vertexNormals`, uno per punto, dà
   * un'ombreggiatura morbida (cilindri, cupole); senza, la faccia ha la sua normale.
   */
  face(points: readonly Vec3[], interior: Vec3, vertexNormals?: readonly Vec3[]): void {
    const first = points[0];
    if (first === undefined) return;
    for (let i = 1; i + 1 < points.length; i += 1) {
      const second = points[i];
      const third = points[i + 1];
      if (second === undefined || third === undefined) continue;
      this.triangle(
        [first, second, third],
        interior,
        vertexNormals && [vertexNormals[0], vertexNormals[i], vertexNormals[i + 1]],
      );
    }
  }

  /**
   * La geometria finale, con il riquadro che la contiene già calcolato. Chi la riceve ne è il
   * proprietario e deve chiamarne `dispose()` (docs/glossary-3d.md#dispose).
   */
  build(): BufferGeometry {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(this.positions), 3));
    geometry.setAttribute('normal', new BufferAttribute(new Float32Array(this.normals), 3));
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    return geometry;
  }

  private triangle(
    corners: readonly [Vec3, Vec3, Vec3],
    interior: Vec3,
    normals: readonly (Vec3 | undefined)[] | undefined,
  ): void {
    const [a] = corners;
    let [, b, c] = corners;
    const [na] = normals ?? [];
    let [, nb, nc] = normals ?? [];
    let normal = cross(sub(b, a), sub(c, a));
    const doubleArea = Math.hypot(...normal);
    if (doubleArea < DEGENERATE_AREA) return;
    if (dot(normal, sub(a, interior)) < 0) {
      // Guarda verso l'interno: scambiando due vertici il triangolo si gira.
      [b, c] = [c, b];
      [nb, nc] = [nc, nb];
      normal = scale(normal, -1);
    }
    const flat = scale(normal, 1 / doubleArea);
    for (const [point, vertexNormal] of [
      [a, na],
      [b, nb],
      [c, nc],
    ] as const) {
      this.positions.push(...point);
      this.normals.push(...(vertexNormal ?? flat));
    }
  }
}

/** Scatola allineata agli assi, da `min` a `max`. */
export function addBox(builder: SolidBuilder, min: Vec3, max: Vec3): void {
  addPrismZ(
    builder,
    [
      [min[0], min[1]],
      [max[0], min[1]],
      [max[0], max[1]],
      [min[0], max[1]],
    ],
    min[2],
    max[2],
  );
}

/**
 * Prisma: un profilo convesso nel piano (x, y), esteso lungo Z da `z0` a `z1`. Con un
 * pentagono a "casetta" è la navata con il tetto a due falde; con un triangolo è il timpano.
 */
export function addPrismZ(
  builder: SolidBuilder,
  profile: readonly Vec2[],
  z0: number,
  z1: number,
): void {
  const centre = centroid2(profile);
  const interior: Vec3 = [centre[0], centre[1], (z0 + z1) / 2];
  const at = ([x, y]: Vec2, z: number): Vec3 => [x, y, z];
  builder.face(
    profile.map((point) => at(point, z0)),
    interior,
  );
  builder.face(
    profile.map((point) => at(point, z1)),
    interior,
  );
  profile.forEach((point, index) => {
    const next = profile[(index + 1) % profile.length] ?? point;
    builder.face([at(point, z0), at(next, z0), at(next, z1), at(point, z1)], interior);
  });
}

/** Piramide a base rettangolare (le cuspidi dei campanili): base a `baseY`, punta a `apexY`. */
export function addPyramid(
  builder: SolidBuilder,
  [x0, z0]: Vec2,
  [x1, z1]: Vec2,
  baseY: number,
  apexY: number,
): void {
  const apex: Vec3 = [(x0 + x1) / 2, apexY, (z0 + z1) / 2];
  const interior: Vec3 = [apex[0], baseY + (apexY - baseY) / 4, apex[2]];
  const base: Vec3[] = [
    [x0, baseY, z0],
    [x1, baseY, z0],
    [x1, baseY, z1],
    [x0, baseY, z1],
  ];
  builder.face(base, interior);
  base.forEach((corner, index) => {
    builder.face([corner, base[(index + 1) % base.length] ?? corner, apex], interior);
  });
}

/** Punto della circonferenza di raggio 1 nel piano (x, z), a `segments` divisioni. */
const ring = (index: number, segments: number): Vec2 => {
  const angle = (2 * Math.PI * index) / segments;
  return [Math.cos(angle), Math.sin(angle)];
};

/**
 * Cilindro verticale (il tamburo della cupola, la lanterna). Un poligono di `segments` lati:
 * con le normali dei vertici dirette verso l'esterno la luce lo fa sembrare rotondo.
 */
export function addCylinderY(
  builder: SolidBuilder,
  [cx, cz]: Vec2,
  radius: number,
  y0: number,
  y1: number,
  segments: number,
): void {
  const interior: Vec3 = [cx, (y0 + y1) / 2, cz];
  const point = (index: number, y: number): Vec3 => {
    const [u, v] = ring(index, segments);
    return [cx + radius * u, y, cz + radius * v];
  };
  const outward = (index: number): Vec3 => {
    const [u, v] = ring(index, segments);
    return [u, 0, v];
  };
  const indices = Array.from({ length: segments }, (_, index) => index);
  builder.face(
    indices.map((index) => point(index, y0)),
    interior,
  );
  builder.face(
    indices.map((index) => point(index, y1)),
    interior,
  );
  for (const index of indices) {
    const next = index + 1;
    builder.face([point(index, y0), point(next, y0), point(next, y1), point(index, y1)], interior, [
      outward(index),
      outward(next),
      outward(next),
      outward(index),
    ]);
  }
}

/**
 * Semisfera (la cupola) con la base a quota `centre[1]`: `rings` fasce dall'imposta alla
 * sommità, ciascuna di `segments` spicchi. Le normali dei vertici sono i raggi della sfera.
 */
export function addDome(
  builder: SolidBuilder,
  centre: Vec3,
  radius: number,
  segments: number,
  rings: number,
): void {
  const [cx, cy, cz] = centre;
  const interior: Vec3 = [cx, cy + radius / 2, cz];
  const direction = (index: number, level: number): Vec3 => {
    const elevation = (Math.PI / 2) * (level / rings);
    const [u, v] = ring(index, segments);
    return [Math.cos(elevation) * u, Math.sin(elevation), Math.cos(elevation) * v];
  };
  const point = (index: number, level: number): Vec3 => {
    const [dx, dy, dz] = direction(index, level);
    return [cx + radius * dx, cy + radius * dy, cz + radius * dz];
  };
  const indices = Array.from({ length: segments }, (_, index) => index);
  builder.face(
    indices.map((index) => point(index, 0)),
    interior,
  );
  for (let level = 0; level < rings; level += 1) {
    for (const index of indices) {
      const next = index + 1;
      // Nell'ultima fascia i due punti in alto coincidono (la sommità): uno dei due
      // triangoli della faccia è degenere e viene scartato.
      builder.face(
        [point(index, level), point(next, level), point(next, level + 1), point(index, level + 1)],
        interior,
        [
          direction(index, level),
          direction(next, level),
          direction(next, level + 1),
          direction(index, level + 1),
        ],
      );
    }
  }
}

function centroid2(points: readonly Vec2[]): Vec2 {
  let x = 0;
  let y = 0;
  for (const [px, py] of points) {
    x += px;
    y += py;
  }
  return [x / points.length, y / points.length];
}
